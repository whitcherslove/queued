-- Queued · the feed shows the cover the author chose (Edit details → a different cover / poster / background),
-- not the default one — the same as Telegram posts already do. Safe to run more than once.
create or replace function public.activity_feed(lim int default 40, before timestamptz default null)
returns table (id uuid, user_id uuid, name text, handle text, avatar_url text, kind text, section text, seasons_label text, season int, tier text, score numeric,
               platform text, format text, created_at timestamptz, title_id uuid, title text, poster_url text, year int, mine boolean, coop_names text[], can_delete boolean, backdrop_url text, reactions jsonb,
               scale int)
language sql stable security definer set search_path = public as $$
  select a.id, a.user_id, p.display_name, p.handle, p.avatar_url, a.kind, a.section, a.seasons_label, a.season, a.tier, a.score, a.platform, a.format, a.created_at,
         t.id, t.title, coalesce(nullif(l.overrides->>'poster_url', ''), t.poster_url), t.year, a.user_id = auth.uid(),
         (select array_agg(coalesce(cp.display_name, '@' || cp.handle)) from public.profiles cp where cp.id = any (a.coop_with) and public.shares_company(auth.uid(), cp.id)),
         a.user_id = auth.uid() or public.is_admin(), coalesce(nullif(l.overrides->>'backdrop_url', ''), t.backdrop_url),
         (select coalesce(jsonb_agg(jsonb_build_object('emoji', r.emoji, 'count', r.n, 'mine', r.mine) order by r.emoji), '[]'::jsonb)
            from (select emoji, count(*) as n, bool_or(user_id = auth.uid()) as mine from public.activity_reactions where activity_id = a.id group by emoji) r),
         case when (p.settings->>'scale') = '10' then 10 else 5 end
  from public.activity a join public.titles t on t.id = a.title_id left join public.library l on l.id = a.library_id left join public.profiles p on p.id = a.user_id
  where (a.user_id = auth.uid() or public.is_friend(auth.uid(), a.user_id)) and (before is null or a.created_at < before)
  order by a.created_at desc limit least(lim, 100);
$$;
grant execute on function public.activity_feed(int, timestamptz) to authenticated;
