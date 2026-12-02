-- Queued · a show's viewings are worked out again from the dates every time its journal changes
-- (an entry added "Watched before", moved to another date, or deleted) — not stamped once and kept.
-- Rule (oldest entry first): an entry covering seasons already watched in the current viewing starts a new
-- viewing (a rewatch); an entry with new seasons continues it. A rewatch going on now keeps its own entries.
-- Season ratings follow their viewing. Safe to run more than once.

create or replace function public.regroup_show(lid uuid) returns void language plpgsql security definer set search_path = public as $$
declare lib record; g record; vk timestamptz; covered int[]; s int[]; prev_end timestamptz; started boolean; n int; maxs int;
        cur timestamptz; m record;
begin
  select * into lib from public.library where id = lid;
  if lib is null or lib.section <> 'tv' then return; end if;
  cur := case when lib.rewatch and lib.status in ('playing', 'backlog') and lib.run_started_at is not null then lib.run_started_at end;
  select coalesce(max(season), 1) into maxs from public.title_seasons where title_id = lib.title_id;
  -- remember where every entry was, to move season ratings along
  create temp table if not exists _rg_old (id uuid, k timestamptz) on commit drop;
  delete from _rg_old;
  insert into _rg_old select id, run_key from public.logs where library_id = lid;
  vk := '1970-01-01'; covered := '{}'; prev_end := null; started := false; n := 0;
  for g in select * from public.logs where library_id = lid and (cur is null or watched_at < cur) order by watched_at, created_at loop
    s := coalesce(g.seasons, case when g.season_from is not null then (select array_agg(x) from generate_series(g.season_from, coalesce(g.season_to, g.season_from)) x)
                                  else (select array_agg(x) from generate_series(1, maxs) x) end);
    if started and covered && s then
      vk := prev_end + interval '1 second'; covered := '{}'; n := n + 1;
      update public.logs set run_key = vk, rewatch = true where id = g.id;
    else
      update public.logs set run_key = vk, rewatch = case when n = 0 then false else rewatch end where id = g.id;
    end if;
    covered := covered || s; prev_end := g.watched_at; started := true;
  end loop;
  if cur is not null then update public.logs set run_key = cur where library_id = lid and watched_at >= cur; end if;
  -- season ratings: from each old viewing to the new viewing most of its entries went to
  for m in select o.k as old_k, (select l2.run_key from public.logs l2 join _rg_old o2 on o2.id = l2.id where o2.k is not distinct from o.k and l2.library_id = lid
                                 group by l2.run_key order by count(*) desc limit 1) as new_k
           from (select distinct k from _rg_old) o loop
    if m.new_k is not null and m.old_k is not null and m.new_k <> m.old_k then
      delete from public.season_ratings r where r.library_id = lid and r.run_key = m.new_k
        and exists (select 1 from public.season_ratings r2 where r2.library_id = lid and r2.season = r.season and r2.run_key = m.old_k and r2.rated_at >= r.rated_at);
      update public.season_ratings set run_key = m.new_k where library_id = lid and run_key = m.old_k
        and not exists (select 1 from public.season_ratings r3 where r3.library_id = lid and r3.season = season_ratings.season and r3.run_key = m.new_k);
    end if;
  end loop;
end $$;

-- every change of a show's journal regroups it (run_key / rewatch updates made by the regroup don't trigger it again)
create or replace function public.logs_regroup() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.regroup_show(coalesce(new.library_id, old.library_id));
  return null;
end $$;
drop trigger if exists logs_regroup on public.logs;
create trigger logs_regroup after insert or delete or update of watched_at, seasons, season_from, season_to, scope on public.logs
  for each row execute function public.logs_regroup();

-- once: every show
do $$ declare r record; begin
  for r in select id from public.library where section = 'tv' and exists (select 1 from public.logs where library_id = library.id) loop
    perform public.regroup_show(r.id);
  end loop;
end $$;
