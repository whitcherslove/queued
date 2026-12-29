-- Queued · the whole-series rating goes into the last season's post.
-- A show that has ENDED and you've finished (status "Watched"): your My take is added to the newest
-- "finished · Season N" post of that show (if it's at most 14 days old) — in the feed and in Telegram (the same post is edited,
-- its picture shows the series rating). Shows still running: nothing changes (season ratings only).
-- A one-season show: one rating, labelled "Series". Safe to run more than once.

alter table public.activity add column if not exists show_tier text;
alter table public.activity add column if not exists show_score numeric;
alter table public.activity add column if not exists show_single boolean not null default false;

-- My take (or the status becoming "Watched") → the newest season post of the last 14 days
create or replace function public.activity_series_take() returns trigger language plpgsql security definer set search_path = public as $$
declare st text; n int; aid uuid;
begin
  if new.section <> 'tv' or new.status <> 'done' or coalesce(new.private, false) then return new; end if;
  if tg_op = 'UPDATE' and new.tier is not distinct from old.tier and new.score is not distinct from old.score and old.status = 'done' then return new; end if;
  select coalesce(nullif(new.overrides->>'status', ''), t.data->>'status'),
         (select count(*) from jsonb_array_elements(coalesce(t.data->'seasons', '[]'::jsonb)) x where coalesce((x->>'n')::int, 0) > 0)
    into st, n from public.titles t where t.id = new.title_id;
  if st is null or st not in ('Ended', 'Canceled') then return new; end if;   -- still running: season ratings only
  select a.id into aid from public.activity a
  where a.library_id = new.id and a.kind = 'finished' and a.section = 'tv' and a.created_at > now() - interval '14 days'
  order by a.created_at desc limit 1;
  if aid is null then return new; end if;
  update public.activity set show_tier = new.tier, show_score = new.score, show_single = coalesce(n, 0) <= 1
  where id = aid and (show_tier is distinct from new.tier or show_score is distinct from new.score or show_single is distinct from (coalesce(n, 0) <= 1));
  return new;
end $$;
drop trigger if exists library_series_take on public.library;
create trigger library_series_take after update of tier, score, status on public.library for each row execute function public.activity_series_take();

-- Telegram: a finished post goes out once it has a rating (the season's or the series'), and is edited when either changes
create or replace function public.tg_on_activity() returns trigger language plpgsql security definer set search_path = public as $$
declare off boolean; priv boolean;
begin
  if new.kind = 'finished' then
    if new.tier is null and new.show_tier is null then return new; end if;   -- finished: wait for a rating
    if tg_op = 'UPDATE' and new.tier is not distinct from old.tier and new.score is not distinct from old.score
       and new.show_tier is not distinct from old.show_tier and new.show_score is not distinct from old.show_score and old.kind = 'finished' then return new; end if;
  elsif new.kind in ('started', 'dropped') then
    if tg_op = 'UPDATE' and old.kind = new.kind then return new; end if;   -- post once
  else
    return new;                                     -- season / show ratings: not posted
  end if;
  select telegram_off into off from public.profiles where id = new.user_id;
  select private into priv from public.library where id = new.library_id;
  if coalesce(off, false) or coalesce(priv, false) then return new; end if;
  perform public.push_call(jsonb_build_object('type', 'telegram', 'id', new.id));
  return new;
end $$;
drop trigger if exists activity_tg on public.activity;
create trigger activity_tg after insert or update of tier, score, kind, show_tier, show_score on public.activity for each row execute function public.tg_on_activity();

-- the feed carries the series rating too (the list of columns changes → the function is made again)
drop function if exists public.activity_feed(int, timestamptz);
create function public.activity_feed(lim int default 40, before timestamptz default null)
returns table (id uuid, user_id uuid, name text, handle text, avatar_url text, kind text, section text, seasons_label text, season int, tier text, score numeric,
               platform text, format text, created_at timestamptz, title_id uuid, title text, poster_url text, year int, mine boolean, coop_names text[], can_delete boolean, backdrop_url text, reactions jsonb,
               scale int, show_tier text, show_score numeric, show_single boolean)
language sql stable security definer set search_path = public as $$
  select a.id, a.user_id, p.display_name, p.handle, p.avatar_url, a.kind, a.section, a.seasons_label, a.season, a.tier, a.score, a.platform, a.format, a.created_at,
         t.id, t.title, coalesce(nullif(l.overrides->>'poster_url', ''), t.poster_url), t.year, a.user_id = auth.uid(),
         (select array_agg(coalesce(cp.display_name, '@' || cp.handle)) from public.profiles cp where cp.id = any (a.coop_with) and public.shares_company(auth.uid(), cp.id)),
         a.user_id = auth.uid() or public.is_admin(), coalesce(nullif(l.overrides->>'backdrop_url', ''), t.backdrop_url),
         (select coalesce(jsonb_agg(jsonb_build_object('emoji', r.emoji, 'count', r.n, 'mine', r.mine) order by r.emoji), '[]'::jsonb)
            from (select emoji, count(*) as n, bool_or(user_id = auth.uid()) as mine from public.activity_reactions where activity_id = a.id group by emoji) r),
         case when (p.settings->>'scale') = '10' then 10 else 5 end,
         a.show_tier, a.show_score, a.show_single
  from public.activity a join public.titles t on t.id = a.title_id left join public.library l on l.id = a.library_id left join public.profiles p on p.id = a.user_id
  where (a.user_id = auth.uid() or public.is_friend(auth.uid(), a.user_id)) and (before is null or a.created_at < before)
  order by a.created_at desc limit least(lim, 100);
$$;
grant execute on function public.activity_feed(int, timestamptz) to authenticated;
