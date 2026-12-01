-- Queued · friends in a show's card: their rating says what it's for — "Full series" (their overall rating wins),
-- otherwise their latest rated entry: "Season 6", "Seasons 1–3", "Seasons 1–5 · all aired"; no rating → none. Safe to run more than once.
create or replace function public.seasons_text(s int[]) returns text language sql immutable as $$
  select case when s is null or cardinality(s) = 0 then 'Full series'
              when cardinality(s) = 1 then 'Season ' || s[1]
              when s[cardinality(s)] - s[1] + 1 = cardinality(s) then 'Seasons ' || s[1] || '–' || s[cardinality(s)]
              else 'Seasons ' || array_to_string(s, ', ') end;
$$;

create or replace function public.friends_on_title(t uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by (x->>'rank')::int, x->>'at' desc nulls last), '[]'::jsonb) from (
    select jsonb_build_object('id', p.id, 'name', coalesce(p.display_name, '@' || p.handle), 'avatar_url', p.avatar_url,
      'status', st, 'platinum', l.platinum, 'steam_complete', l.steam_complete,
      'platform', case when st in ('done', 'dropped') then coalesce(g.platform, l.platform) else l.platform end,
      'rank', case st when 'playing' then 1 when 'done' then 2 when 'dropped' then 3 when 'backlog' then 4 else 5 end,
      'tier', case when l.section = 'tv' then coalesce(l.tier, rt.tier) else g.tier end,
      'score', case when l.section = 'tv' then (case when l.tier is not null then l.score else rt.score end) else g.score end,
      'rated', case when l.section <> 'tv' then null
                    when l.tier is not null then 'Full series'
                    when rt.tier is not null then rt.what end,
      'scale', case when (p.settings->>'scale') = '10' then 10 else 5 end,
      'at', coalesce(g.watched_at, l.updated_at)) || public.lib_progress(l.id) as x
    from public.library l
    join public.profiles p on p.id = l.user_id
    left join public.titles tt on tt.id = l.title_id
    left join lateral (select tier, score, watched_at, platform, dropped from public.logs where library_id = l.id order by watched_at desc limit 1) g on true
    -- a show without an overall rating: its latest rated entry, and what that entry covers
    left join lateral (
      select r.tier, r.score,
             public.seasons_text(r.seasons2)
             || case when coalesce(tt.data->>'status', '') not in ('Ended', 'Canceled') and r.seasons2 is not null
                      and r.seasons2[cardinality(r.seasons2)] >= coalesce((select max(s.season) from public.title_seasons s where s.title_id = l.title_id and s.season > 0
                            and exists (select 1 from jsonb_array_elements(s.episodes) e where (e->>'air_date') is not null and (e->>'air_date')::date <= current_date)), 999)
                    then ' · all aired' else '' end as what
      from (select g2.tier, g2.score, g2.watched_at,
                   coalesce(g2.seasons, case when g2.season_from is not null then (select array_agg(n) from generate_series(g2.season_from, coalesce(g2.season_to, g2.season_from)) n) end) as seasons2
            from public.logs g2 where g2.library_id = l.id and g2.tier is not null and not g2.dropped) r
      order by r.watched_at desc limit 1) rt on l.section = 'tv'
    cross join lateral (select case when l.status = 'dropped' or (l.status = 'done' and coalesce(g.dropped, false)) then 'dropped' else l.status end as st) s0
    where l.title_id = t and l.user_id <> auth.uid() and public.is_friend(auth.uid(), l.user_id)
      and not l.private and not coalesce(p.page_hidden, false) and l.status in ('playing', 'done', 'dropped', 'backlog')
  ) s;
$$;
