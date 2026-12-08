-- Queued · Feed: "finished · Season N" only when the season has fully aired and you've watched all of it.
-- Before, catching up on a season still airing (6 of 10 out) already counted as "finished".
-- 1) the rule; 2) removes such wrong feed entries (a season with episodes still to come). Season ratings stay as they are.
-- Safe to run more than once.
create or replace function public.activity_from_marks() returns trigger language plpgsql security definer set search_path = public as $$
declare l record; eps jsonb; total int; aired int; seen int; label text; rk timestamptz;
begin
  if new.season = 0 or new.watched_at < now() - interval '36 hours' then return new; end if;
  select * into l from public.library where id = new.library_id;
  if l is null or l.private or l.section <> 'tv' then return new; end if;
  select episodes into eps from public.title_seasons where title_id = l.title_id and season = new.season;
  if eps is null or jsonb_typeof(eps) <> 'array' then return new; end if;
  total := jsonb_array_length(eps);
  select count(*) into aired from jsonb_array_elements(eps) e where (e ->> 'air_date') is not null and (e ->> 'air_date')::date <= current_date;
  if aired = 0 or aired < total then return new; end if;   -- still airing (or dates unknown): not finished yet
  select count(*) into seen from jsonb_array_elements(eps) e
    where exists (select 1 from public.episode_marks m where m.library_id = l.id and m.season = new.season and m.episode = (e ->> 'n')::int
                  and m.watched_at >= coalesce(case when l.rewatch then l.run_started_at end, '-infinity'::timestamptz));
  if seen < total then return new; end if;
  if exists (select 1 from public.activity a where a.library_id = l.id and a.kind = 'finished' and a.season = new.season and a.created_at > now() - interval '36 hours') then return new; end if;
  label := 'Season ' || new.season;
  rk := public.current_run_key(l.id);
  insert into public.activity (user_id, library_id, title_id, kind, section, season, seasons_label, tier, score, created_at)
  select l.user_id, l.id, l.title_id, 'finished', 'tv', new.season, label, r.tier, r.score, now()
  from (select 1) x left join public.season_ratings r on r.library_id = l.id and r.season = new.season and r.run_key = rk;
  return new;
end $$;

-- 2) wrong entries: "finished · Season N" made from episode marks (no journal entry) for a season that still has episodes to come
delete from public.activity a
using public.library l, public.title_seasons s
where a.kind = 'finished' and a.log_id is null and a.section = 'tv' and a.season is not null
  and l.id = a.library_id and s.title_id = l.title_id and s.season = a.season and jsonb_typeof(s.episodes) = 'array'
  and exists (select 1 from jsonb_array_elements(s.episodes) e where (e ->> 'air_date') is null or (e ->> 'air_date')::date > current_date);
