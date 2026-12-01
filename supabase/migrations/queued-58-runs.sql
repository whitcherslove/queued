-- Queued · update "runs": season ratings per viewing (a rewatch no longer overwrites the first watch's),
-- season events without their own rating carry no rating, taste match compares shows by the overall rating,
-- and a new title always lands on top of its Backlog with a place of its own. Safe to run more than once.

-- 1) season ratings belong to a viewing: run_key = the start of that viewing ('1970-01-01' = the first one)
alter table public.season_ratings add column if not exists run_key timestamptz not null default '1970-01-01';
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'season_ratings_library_id_season_key') then
    alter table public.season_ratings drop constraint season_ratings_library_id_season_key;
  end if;
end $$;
create unique index if not exists season_ratings_run on public.season_ratings (library_id, season, run_key);

-- the key of the viewing going on now: a rewatch is keyed by its start; the first viewing by '1970-01-01'
create or replace function public.current_run_key(lid uuid) returns timestamptz language sql stable security definer set search_path = public as $$
  select case when l.rewatch and l.run_started_at is not null then l.run_started_at else '1970-01-01'::timestamptz end
  from public.library l where l.id = lid;
$$;
grant execute on function public.current_run_key(uuid) to authenticated;

-- ratings already given in the current rewatch move to it (by date: on or after its start)
update public.season_ratings r set run_key = k.key
from (select l.id, public.current_run_key(l.id) as key, l.run_started_at from public.library l where l.section = 'tv') k
where r.library_id = k.id and k.key > '1970-01-01' and r.run_key = '1970-01-01' and r.rated_at >= k.run_started_at::date;

-- 2) "finished · Season N" takes the rating of THIS viewing's season (none → no rating)
create or replace function public.activity_from_marks() returns trigger language plpgsql security definer set search_path = public as $$
declare l record; eps jsonb; aired int; seen int; label text; rk timestamptz;
begin
  if new.season = 0 or new.watched_at < now() - interval '36 hours' then return new; end if;
  select * into l from public.library where id = new.library_id;
  if l is null or l.private or l.section <> 'tv' then return new; end if;
  select episodes into eps from public.title_seasons where title_id = l.title_id and season = new.season;
  if eps is null then return new; end if;
  select count(*) into aired from jsonb_array_elements(eps) e where (e ->> 'air_date') is not null and (e ->> 'air_date')::date <= current_date;
  select count(*) into seen from jsonb_array_elements(eps) e
    where (e ->> 'air_date') is not null and (e ->> 'air_date')::date <= current_date
      and exists (select 1 from public.episode_marks m where m.library_id = l.id and m.season = new.season and m.episode = (e ->> 'n')::int
                  and m.watched_at >= coalesce(case when l.rewatch then l.run_started_at end, '-infinity'::timestamptz));
  if aired = 0 or seen < aired then return new; end if;
  if exists (select 1 from public.activity a where a.library_id = l.id and a.kind = 'finished' and a.season = new.season and a.created_at > now() - interval '36 hours') then return new; end if;
  label := 'Season ' || new.season;
  rk := public.current_run_key(l.id);
  insert into public.activity (user_id, library_id, title_id, kind, section, season, seasons_label, tier, score, created_at)
  select l.user_id, l.id, l.title_id, 'finished', 'tv', new.season, label, r.tier, r.score, now()
  from (select 1) x left join public.season_ratings r on r.library_id = l.id and r.season = new.season and r.run_key = rk;
  return new;
end $$;

-- a season rating joins that season's "finished" entry of the same viewing only (never an old one)
create or replace function public.activity_from_season() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.activity set tier = new.tier, score = new.score
  where library_id = new.library_id and kind = 'finished' and season = new.season and log_id is null
    and created_at >= case when new.run_key > '1970-01-01' then new.run_key else '-infinity'::timestamptz end;
  return new;
end $$;

-- 3) taste match: shows are compared by the overall rating of the show (not by a season's), the rest by the latest entry
create or replace function public.taste_tiers(u uuid, only_shared boolean) returns table (title_id uuid, tier text) language sql stable security definer set search_path = public as $$
  select l.title_id, l.tier from public.library l
  where l.user_id = u and l.section = 'tv' and l.tier is not null and (not only_shared or not l.private)
  union all
  select distinct on (l.title_id) l.title_id, g.tier from public.logs g join public.library l on l.id = g.library_id
  where l.user_id = u and l.section <> 'tv' and g.tier is not null and (not only_shared or not l.private)
  order by 1, 2;
$$;
create or replace function public.friend_summary(friend uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p record; res jsonb; rk jsonb := '{"filth":1,"sobad":2,"fine":3,"awesome":4,"ten":5}'; m jsonb;
begin
  select id, display_name, handle, avatar_url, page_hidden into p from public.profiles where id = friend;
  if p.page_hidden and friend <> auth.uid() then
    return jsonb_build_object('hidden', true, 'profile', jsonb_build_object('name', p.display_name, 'handle', p.handle, 'avatar_url', p.avatar_url));
  end if;
  res := public.friend_summary_full(friend);
  res := jsonb_set(res, '{now}', coalesce((
    select jsonb_agg(n || coalesce(public.lib_progress(l.id), '{}'::jsonb))
    from jsonb_array_elements(res->'now') n
    left join public.library l on l.user_id = friend and l.title_id = (n->>'title_id')::uuid), '[]'::jsonb));
  select jsonb_build_object('common', count(*),
           'pct', case when count(*) > 0 then round(100 - avg(abs((rk->>a.tier)::int - (rk->>b.tier)::int)) * 25) end,
           'both', coalesce((select jsonb_agg(y) from (
              select jsonb_build_object('title', t2.title, 'poster_url', t2.poster_url, 'mine', a2.tier, 'theirs', b2.tier) y
              from public.taste_tiers(auth.uid(), false) a2 join public.taste_tiers(friend, true) b2 on b2.title_id = a2.title_id
              join public.titles t2 on t2.id = a2.title_id where a2.tier in ('filth','sobad','fine','awesome','ten') and b2.tier in ('filth','sobad','fine','awesome','ten') limit 8) z), '[]'::jsonb))
    into m
  from public.taste_tiers(auth.uid(), false) a join public.taste_tiers(friend, true) b on b.title_id = a.title_id
  where a.tier in ('filth','sobad','fine','awesome','ten') and b.tier in ('filth','sobad','fine','awesome','ten');
  return jsonb_set(res, '{match}', m);
end $$;
grant execute on function public.friend_summary(uuid) to authenticated;

-- 4) a new title lands on top of its section's Backlog, with a place no one else has
-- (a place that's already taken, or none, → the top; an import keeps the order it was given)
create or replace function public.library_new_on_top() returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- on update: only when something moves back to the Backlog (reordering never goes through here)
  if tg_op = 'UPDATE' and not (new.status = 'backlog' and old.status is distinct from 'backlog') then return new; end if;
  if new.position is null or exists (select 1 from public.library where user_id = new.user_id and section = new.section and position = new.position and id <> new.id) then
    select coalesce(min(position), 1) - 1 into new.position from public.library where user_id = new.user_id and section = new.section;
  end if;
  return new;
end $$;
drop trigger if exists library_new_on_top on public.library;
create trigger library_new_on_top before insert or update of status on public.library for each row execute function public.library_new_on_top();

-- once: places that two titles share get untangled (same order otherwise; among equals the newest first)
with ranked as (
  select id, row_number() over (partition by user_id, section order by position, created_at desc, id) as rn
  from public.library
  where (user_id, section) in (select user_id, section from public.library group by user_id, section, position having count(*) > 1)
)
update public.library l set position = r.rn from ranked r where r.id = l.id;
