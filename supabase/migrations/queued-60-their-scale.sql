-- Queued · friends' scores are shown as they rated them: the feed, a friend's page and the Friends block
-- also carry the author's scale (5 or 10). Safe to run more than once.
drop function if exists public.activity_feed(int, timestamptz);
create function public.activity_feed(lim int default 40, before timestamptz default null)
returns table (id uuid, user_id uuid, name text, handle text, avatar_url text, kind text, section text, seasons_label text, season int, tier text, score numeric,
               platform text, format text, created_at timestamptz, title_id uuid, title text, poster_url text, year int, mine boolean, coop_names text[], can_delete boolean, backdrop_url text, reactions jsonb,
               scale int)
language sql stable security definer set search_path = public as $$
  select a.id, a.user_id, p.display_name, p.handle, p.avatar_url, a.kind, a.section, a.seasons_label, a.season, a.tier, a.score, a.platform, a.format, a.created_at,
         t.id, t.title, t.poster_url, t.year, a.user_id = auth.uid(),
         (select array_agg(coalesce(cp.display_name, '@' || cp.handle)) from public.profiles cp where cp.id = any (a.coop_with) and public.shares_company(auth.uid(), cp.id)),
         a.user_id = auth.uid() or public.is_admin(), t.backdrop_url,
         (select coalesce(jsonb_agg(jsonb_build_object('emoji', r.emoji, 'count', r.n, 'mine', r.mine) order by r.emoji), '[]'::jsonb)
            from (select emoji, count(*) as n, bool_or(user_id = auth.uid()) as mine from public.activity_reactions where activity_id = a.id group by emoji) r),
         case when (p.settings->>'scale') = '10' then 10 else 5 end
  from public.activity a join public.titles t on t.id = a.title_id left join public.profiles p on p.id = a.user_id
  where (a.user_id = auth.uid() or public.is_friend(auth.uid(), a.user_id)) and (before is null or a.created_at < before)
  order by a.created_at desc limit least(lim, 100);
$$;
grant execute on function public.activity_feed(int, timestamptz) to authenticated;

-- friend page: the friend's scale
create or replace function public.friend_scale(u uuid) returns int language sql stable security definer set search_path = public as $$
  select case when (settings->>'scale') = '10' then 10 else 5 end from public.profiles where id = u;
$$;
grant execute on function public.friend_scale(uuid) to authenticated;

-- friends in your card: their scale and score too
create or replace function public.friends_on_title(t uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by (x->>'rank')::int, x->>'at' desc nulls last), '[]'::jsonb) from (
    select jsonb_build_object('id', p.id, 'name', coalesce(p.display_name, '@' || p.handle), 'avatar_url', p.avatar_url,
      'status', st, 'platinum', l.platinum, 'steam_complete', l.steam_complete,
      'platform', case when st in ('done', 'dropped') then coalesce(g.platform, l.platform) else l.platform end,
      'rank', case st when 'playing' then 1 when 'done' then 2 when 'dropped' then 3 when 'backlog' then 4 else 5 end,
      'tier', case when l.section = 'tv' then coalesce(l.tier, g.tier) else g.tier end,
      'score', case when l.section = 'tv' then coalesce(l.score, g.score) else g.score end,
      'scale', case when (p.settings->>'scale') = '10' then 10 else 5 end,
      'at', coalesce(g.watched_at, l.updated_at)) || public.lib_progress(l.id) as x
    from public.library l
    join public.profiles p on p.id = l.user_id
    left join lateral (select tier, score, watched_at, platform, dropped from public.logs where library_id = l.id order by watched_at desc limit 1) g on true
    cross join lateral (select case when l.status = 'dropped' or (l.status = 'done' and coalesce(g.dropped, false)) then 'dropped' else l.status end as st) s0
    where l.title_id = t and l.user_id <> auth.uid() and public.is_friend(auth.uid(), l.user_id)
      and not l.private and not coalesce(p.page_hidden, false) and l.status in ('playing', 'done', 'dropped', 'backlog')
  ) s;
$$;
