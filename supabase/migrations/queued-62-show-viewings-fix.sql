-- Queued · shows: viewings by what really happened, and new seasons continue the latest viewing.
-- 1) A show's entries are grouped into viewings by their dates: an entry that covers seasons already watched in the
--    current viewing starts a new one (a rewatch); an entry with new seasons (e.g. Season 4 after a rewatch of 1–3)
--    continues it. The first viewing is the earliest; "rewatch" flags follow (first viewing — no; a later one's first entry — yes).
-- 2) Season ratings go to the viewing their date falls into.
-- 3) From now on, an entry or a season rating outside a rewatch continues the LATEST viewing (not the first).
-- Shows with a rewatch going on right now are left as they are. Safe to run more than once.

-- the viewing going on: a rewatch → its start; otherwise the latest viewing of the show
create or replace function public.current_run_key(lid uuid) returns timestamptz language sql stable security definer set search_path = public as $$
  select case when l.rewatch and l.run_started_at is not null then l.run_started_at
              else coalesce((select g.run_key from public.logs g where g.library_id = l.id and g.run_key is not null order by g.watched_at desc limit 1), '1970-01-01') end
  from public.library l where l.id = lid;
$$;
create or replace function public.logs_run_key() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.run_key is null and exists (select 1 from public.library where id = new.library_id and section = 'tv') then
    new.run_key := coalesce(public.current_run_key(new.library_id), '1970-01-01');
  end if;
  return new;
end $$;

do $$
declare lib record; g record; vk timestamptz; covered int[]; s int[]; prev_end timestamptz; started boolean; n int; maxs int;
begin
  for lib in select l.* from public.library l where l.section = 'tv'
             and not (l.rewatch and l.status in ('playing', 'backlog'))
             and (select count(*) from public.logs where library_id = l.id) > 1 loop
    select coalesce(max(season), 1) into maxs from public.title_seasons where title_id = lib.title_id;
    vk := '1970-01-01'; covered := '{}'; prev_end := null; started := false; n := 0;
    for g in select * from public.logs where library_id = lib.id order by watched_at loop
      s := coalesce(g.seasons, case when g.season_from is not null then (select array_agg(x) from generate_series(g.season_from, coalesce(g.season_to, g.season_from)) x)
                                    else (select array_agg(x) from generate_series(1, maxs) x) end);
      if started and covered && s then                       -- seasons already watched in this viewing → a new viewing starts
        vk := prev_end + interval '1 second'; covered := '{}'; n := n + 1;
        update public.logs set run_key = vk, rewatch = true where id = g.id;
      else
        update public.logs set run_key = vk, rewatch = case when n = 0 then false else rewatch end where id = g.id;
      end if;
      covered := covered || s; prev_end := g.watched_at; started := true;
    end loop;
  end loop;
end $$;

-- season ratings → the viewing their date falls into (if two land on the same season of one viewing, the later one stays)
with v as (
  select g.library_id, g.run_key, min(g.watched_at) as first_at from public.logs g join public.library l on l.id = g.library_id
  where l.section = 'tv' and not (l.rewatch and l.status in ('playing', 'backlog')) group by g.library_id, g.run_key),
w as (select library_id, run_key, case when run_key = '1970-01-01' then '-infinity'::timestamptz else run_key end as from_at,
             lead(case when run_key = '1970-01-01' then '-infinity'::timestamptz else run_key end) over (partition by library_id order by first_at) as to_at
      from v),
target as (
  select r.library_id, r.season, r.run_key as old_key, w.run_key as new_key, r.rated_at,
         row_number() over (partition by r.library_id, r.season, w.run_key order by r.rated_at desc) as rn
  from public.season_ratings r join w on w.library_id = r.library_id
   and r.rated_at::timestamptz >= w.from_at and (w.to_at is null or r.rated_at::timestamptz < w.to_at))
, gone as (delete from public.season_ratings r using target t
           where r.library_id = t.library_id and r.season = t.season and r.run_key = t.old_key and t.rn > 1 returning 1)
update public.season_ratings r set run_key = t.new_key from target t
where r.library_id = t.library_id and r.season = t.season and r.run_key = t.old_key and t.rn = 1 and r.run_key <> t.new_key;
