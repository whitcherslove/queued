-- Queued · a friend's "Now" line for a show: the furthest episode they've watched in the seasons they're watching now
-- (not the last one they happened to tap, not one from seasons seen before), "Up next: S17 · E1" before the first one,
-- and "All aired watched" when everything out is watched. Only this one function changes. Safe to run more than once.
create or replace function public.lib_progress(lid uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare l record; total int; seen int; last record; tot int; pos int; sc int[];
begin
  select * into l from public.library where id = lid;
  if l is null or l.status not in ('playing', 'dropped') then return '{}'::jsonb; end if;
  if l.section = 'tv' then
    sc := public.plan_scope(l.title_id, l.plan_seasons, l.plan_from, l.plan_to);
    -- only seasons that have started airing count — with all their episodes
    with started as (
      select s.season, s.episodes from public.title_seasons s
      where s.title_id = l.title_id and s.season = any (sc)
        and exists (select 1 from jsonb_array_elements(s.episodes) e where (e->>'air_date') is not null and (e->>'air_date')::date <= current_date))
    select (select count(*) from started st cross join lateral jsonb_array_elements(st.episodes) e),
           (select count(*) from public.episode_marks m where m.library_id = l.id and m.season in (select season from started)
              and (not l.rewatch or l.run_started_at is null or m.watched_at >= l.run_started_at))
      into total, seen;
    select season, episode into last from public.episode_marks m where m.library_id = l.id and m.season = any (sc) and m.season > 0   -- within the seasons being watched now
      and (not l.rewatch or l.run_started_at is null or m.watched_at >= l.run_started_at) order by m.season desc, m.episode desc limit 1;   -- the furthest episode watched, not the last one tapped
    if l.status = 'dropped' and last.season is null then return '{}'::jsonb; end if;
    return jsonb_build_object('pct', case when total > 0 then least(100, round(seen * 100.0 / total)) end,
                              'label', case when total > 0 and seen >= total then 'All aired watched'
                                            when last.season is not null then 'S' || last.season || ' · E' || last.episode
                                            when sc is not null and array_length(sc, 1) > 0 then 'Up next: S' || sc[1] || ' · E1' else 'Just started' end);
  elsif l.section = 'books' then
    tot := nullif(coalesce(case when l.format = 'audio' then (l.overrides->>'audio_min')::int end, (l.overrides->>'pages')::int,
                           (select (data->>'pages')::int from public.titles where id = l.title_id)), 0);
    pos := l.position_at;
    if l.status = 'dropped' and pos is null and l.progress is null then return '{}'::jsonb; end if;
    return jsonb_build_object('pct', l.progress,
      'label', case when pos is not null and tot is not null then (case when l.format = 'audio' then pos || ' of ' || tot || ' min' else 'p. ' || pos || ' of ' || tot end)
                    when l.progress is not null then round(l.progress) || '%' else 'Just started' end);
  else
    if l.status = 'dropped' and l.progress is null then return '{}'::jsonb; end if;
    return jsonb_build_object('pct', l.progress, 'label', case when l.progress is not null then round(l.progress) || '%' else 'Just started' end);
  end if;
end $$;
