-- Queued · Stats: hours of shows from each watched episode's own length (TMDB), not ~40 min per episode.
-- An episode without a length counts as the show's usual one (the middle of its known lengths), else the show's runtime, else 45 min.
-- New read-only function; nothing else changes. Safe to run more than once.
create or replace function public.my_mark_minutes(since timestamptz default '2000-01-01')
returns table (watched_at timestamptz, minutes int)
language sql stable security definer set search_path = public as $$
  with mine as (
    select m.id, m.watched_at, m.season, m.episode, l.title_id
    from public.episode_marks m join public.library l on l.id = m.library_id
    where l.user_id = auth.uid() and m.watched_at >= since),
  eps as (
    select s.title_id, s.season, (e->>'n')::int as n, nullif((e->>'runtime')::numeric, 0)::int as rt
    from public.title_seasons s cross join lateral jsonb_array_elements(s.episodes) e
    where s.title_id in (select distinct title_id from mine) and jsonb_typeof(s.episodes) = 'array'),
  usual as (
    select title_id, percentile_disc(0.5) within group (order by rt) as u from eps where rt is not null group by title_id)
  select mi.watched_at, coalesce(ep.rt, us.u, t.runtime, 45)::int
  from mine mi
  join public.titles t on t.id = mi.title_id
  left join eps ep on ep.title_id = mi.title_id and ep.season = mi.season and ep.n = mi.episode
  left join usual us on us.title_id = mi.title_id
  order by mi.watched_at, mi.id;
$$;
grant execute on function public.my_mark_minutes(timestamptz) to authenticated;
