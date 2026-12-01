-- Queued · friends in a show's card: their rating says what it's for —
-- "Full series" (their overall rating — wins over everything else), or the latest rated entry's seasons
-- ("Seasons 1–3", "Season 6", "Seasons 1–5 · all aired" for a show still running); no rating → none. Safe to run more than once.
create or replace function public.seasons_text(s int[], f int, t int) returns text language sql immutable as $$
  select case
    when s is not null and array_length(s, 1) = 1 then 'Season ' || s[1]
    when s is not null and s[array_length(s, 1)] - s[1] + 1 = array_length(s, 1) then 'Seasons ' || s[1] || '–' || s[array_length(s, 1)]
    when s is not null then 'Seasons ' || array_to_string(s, ', ')
    when f is not null and coalesce(t, f) = f then 'Season ' || f
    when f is not null then 'Seasons ' || f || '–' || t
    else 'Full series' end;
$$;

create or replace function public.friends_on_title(t uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by (x->>'rank')::int, x->>'at' desc nulls last), '[]'::jsonb) from (
    select jsonb_build_object('id', p.id, 'name', coalesce(p.display_name, '@' || p.handle), 'avatar_url', p.avatar_url,
      'status', st, 'platinum', l.platinum, 'steam_complete', l.steam_complete,
      'platform', case when st in ('done', 'dropped') then coalesce(g.platform, l.platform) else l.platform end,
      'rank', case st when 'playing' then 1 when 'done' then 2 when 'dropped' then 3 when 'backlog' then 4 else 5 end,
      'tier', case when l.section = 'tv' then coalesce(l.tier, rt.tier) else g.tier end,
      'score', case when l.section = 'tv' then case when l.tier is not null then l.score else rt.score end else g.score end,
      'rated', case when l.section <> 'tv' then null
                    when l.tier is not null then 'Full series'
                    when rt.tier is not null then rt.what || case when rt.what <> 'Full series' and coalesce(ti.data->>'status', '') not in ('Ended', 'Canceled')
                                                                  and rt.last_season >= coalesce((select max(s.season) from public.title_seasons s where s.title_id = l.title_id and s.season > 0
                                                                     and exists (select 1 from jsonb_array_elements(s.episodes) e where (e->>'air_date')::date <= current_date)), 0)
                                                                 then ' · all aired' else '' end end,
      'scale', case when (p.settings->>'scale') = '10' then 10 else 5 end,
      'at', coalesce(g.watched_at, l.updated_at)) || public.lib_progress(l.id) as x
    from public.library l
    join public.profiles p on p.id = l.user_id
    join public.titles ti on ti.id = l.title_id
    left join lateral (select tier, score, watched_at, platform, dropped from public.logs where library_id = l.id order by watched_at desc limit 1) g on true
    -- a show: the latest entry that has a rating, and what it covers
    left join lateral (select tier, score, public.seasons_text(seasons, season_from, season_to) as what,
                              coalesce(seasons[array_length(seasons, 1)], season_to, season_from, 0) as last_season
                       from public.logs where library_id = l.id and l.section = 'tv' and tier is not null and not dropped
                       order by watched_at desc limit 1) rt on true
    cross join lateral (select case when l.status = 'dropped' or (l.status = 'done' and coalesce(g.dropped, false)) then 'dropped' else l.status end as st) s0
    where l.title_id = t and l.user_id <> auth.uid() and public.is_friend(auth.uid(), l.user_id)
      and not l.private and not coalesce(p.page_hidden, false) and l.status in ('playing', 'done', 'dropped', 'backlog')
  ) s;
$$;
