-- Queued · Shows: one entry per finish, the feed talks about seasons only, no stray season ratings.
-- 1) add_show_log(): writes a show's journal entry once — a second call for the same seasons in the same viewing
--    (double tap, Home + card, two phones) returns the entry that's already there.
-- 2) Feed for shows = seasons only: "finished · Season N" with that season's rating. The show's overall My take
--    and multi-season journal entries no longer post or change feed entries. Unmarking a just-finished season
--    takes its fresh feed entry away. Dropped shows still post "dropped".
-- 3) Season ratings left on a viewing that no longer exists move to the viewing they belong to (newer one wins).
-- 4) Fixes such stray ratings that are already there.
-- Safe to run more than once.

-- ---------- 1) one entry per finish ----------
create or replace function public.log_season_set(scope text, s_from int, s_to int, list int[]) returns int[] language sql immutable as $$
  select case when list is not null and cardinality(list) > 0 then (select array_agg(x order by x) from (select distinct unnest(list) x) q)
              when s_from is not null then (select array_agg(x) from generate_series(s_from, coalesce(s_to, s_from)) x)
              else null end;
$$;

create or replace function public.add_show_log(lid uuid, p jsonb) returns public.logs language plpgsql set search_path = public as $$
declare lib record; rk timestamptz; want int[]; hit public.logs; res public.logs;
begin
  select * into lib from public.library where id = lid and user_id = auth.uid();
  if lib is null then raise exception 'Not your show'; end if;
  perform pg_advisory_xact_lock(hashtext('show-log:' || lid::text));   -- two calls at once: the second waits, then finds the first one's entry
  rk := public.current_run_key(lid);
  want := public.log_season_set(p->>'scope', (p->>'season_from')::int, (p->>'season_to')::int,
            case when jsonb_typeof(p->'seasons') = 'array' then (select array_agg(x::int) from jsonb_array_elements_text(p->'seasons') x) end);
  select * into hit from public.logs g
  where g.library_id = lid and not g.dropped and g.run_key is not distinct from rk and g.created_at > now() - interval '6 hours'
    and public.log_season_set(g.scope, g.season_from, g.season_to, g.seasons) is not distinct from want
  order by g.created_at desc limit 1;
  if hit.id is not null then return hit; end if;
  insert into public.logs (library_id, scope, season_from, season_to, seasons, watched_at, tier, score, rewatch)
  values (lid, coalesce(p->>'scope', 'show'), (p->>'season_from')::int, (p->>'season_to')::int,
          case when jsonb_typeof(p->'seasons') = 'array' then (select array_agg(x::int) from jsonb_array_elements_text(p->'seasons') x) end,
          coalesce((p->>'watched_at')::timestamptz, now()), p->>'tier', (p->>'score')::numeric, coalesce((p->>'rewatch')::boolean, false))
  returning * into res;
  return res;
end $$;
grant execute on function public.add_show_log(uuid, jsonb) to authenticated;

-- ---------- 2) the feed for shows: seasons only ----------
-- journal entries of shows don't post (the season posts come from the episodes); dropped still does
create or replace function public.activity_from_log() returns trigger language plpgsql security definer set search_path = public as $$
declare l record; rated boolean := new.tier is not null or new.score is not null; has boolean; fresh boolean := new.watched_at > now() - interval '36 hours';
begin
  select * into l from public.library where id = new.library_id;
  if l is null or l.private then return new; end if;
  if l.section = 'tv' and not new.dropped then return new; end if;
  select exists (select 1 from public.activity where log_id = new.id) into has;
  if has then
    update public.activity set tier = new.tier, score = new.score, kind = case when new.dropped then 'dropped' else 'finished' end,
      coop_with = coalesce(new.coop_with, coop_with) where log_id = new.id;
  elsif fresh and (new.dropped or rated or l.section <> 'movies') then
    insert into public.activity (user_id, library_id, log_id, title_id, kind, section, season, seasons_label, tier, score, platform, format, coop_with, created_at)
    values (l.user_id, l.id, new.id, l.title_id, case when new.dropped then 'dropped' else 'finished' end, l.section,
            coalesce(new.season_from, new.seasons[1]), public.seasons_label(new.scope, new.season_from, new.season_to, new.seasons),
            new.tier, new.score, coalesce(new.platform, l.platform), coalesce(new.format, l.format), coalesce(new.coop_with, l.coop_with), now())
    on conflict (log_id) where log_id is not null do nothing;
  end if;
  return new;
end $$;

-- the show's overall rating (My take) never touches the feed
create or replace function public.activity_from_library() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.private then delete from public.activity where library_id = new.id; return new; end if;
  if new.status = 'playing' and (tg_op = 'INSERT' or old.status is distinct from 'playing') then
    insert into public.activity (user_id, library_id, title_id, kind, section, platform, format, coop_with, season, seasons_label)
    values (new.user_id, new.id, new.title_id, 'started', new.section, new.platform, new.format, new.coop_with,
            case when new.section = 'tv' then coalesce(new.plan_seasons[1], new.plan_from) end,
            case when new.section = 'tv' then
              case when new.plan_seasons is not null or new.plan_from is not null then public.seasons_label('seasons', new.plan_from, new.plan_to, new.plan_seasons)
                   else 'Full series' end end);
  end if;
  return new;
end $$;

-- a season's rating goes to that season's newest "finished" post
create or replace function public.activity_from_season() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.activity set tier = new.tier, score = new.score
  where id = (select id from public.activity where library_id = new.library_id and kind = 'finished' and section = 'tv'
                and season = new.season and seasons_label = 'Season ' || new.season
              order by created_at desc limit 1);
  return new;
end $$;

-- unmarking an episode of a season you just finished takes the fresh "finished · Season N" away
create or replace function public.activity_unmark() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.activity a
  where a.library_id = old.library_id and a.kind = 'finished' and a.section = 'tv' and a.log_id is null
    and a.season = old.season and a.seasons_label = 'Season ' || old.season and a.created_at > now() - interval '36 hours';
  return old;
end $$;
drop trigger if exists marks_unmark_activity on public.episode_marks;
create trigger marks_unmark_activity after delete on public.episode_marks for each row execute function public.activity_unmark();

-- ---------- 3) stray season ratings follow their viewing ----------
create or replace function public.adopt_stray_ratings(lid uuid) returns void language plpgsql security definer set search_path = public as $$
declare lib record; cur timestamptz; home timestamptz; r record;
begin
  select * into lib from public.library where id = lid;
  if lib is null or lib.section <> 'tv' then return; end if;
  cur := case when lib.rewatch and lib.status in ('playing', 'backlog') and lib.run_started_at is not null then lib.run_started_at end;
  -- where a stray rating goes: the current rewatch if one is on, else the latest viewing that has entries, else the first
  home := coalesce(cur, (select g.run_key from public.logs g where g.library_id = lid and g.run_key is not null order by g.watched_at desc limit 1), '1970-01-01');
  for r in select * from public.season_ratings s
           where s.library_id = lid and s.run_key is distinct from '1970-01-01'::timestamptz and s.run_key is distinct from cur
             and not exists (select 1 from public.logs g where g.library_id = lid and g.run_key = s.run_key) loop
    if exists (select 1 from public.season_ratings x where x.library_id = lid and x.season = r.season and x.run_key = home) then
      update public.season_ratings x set tier = r.tier, score = r.score, rated_at = r.rated_at
      where x.library_id = lid and x.season = r.season and x.run_key = home and x.rated_at <= r.rated_at;
    else
      insert into public.season_ratings (library_id, season, tier, score, rated_at, run_key) values (lid, r.season, r.tier, r.score, r.rated_at, home);
    end if;
    delete from public.season_ratings x where x.library_id = lid and x.season = r.season and x.run_key = r.run_key;
  end loop;
end $$;

create or replace function public.logs_regroup() returns trigger language plpgsql security definer set search_path = public as $$
declare lid uuid := coalesce(new.library_id, old.library_id);
begin
  perform public.regroup_show(lid);
  perform public.adopt_stray_ratings(lid);
  return null;
end $$;

-- ---------- 4) the stray ratings already there ----------
do $$ declare x record; begin
  for x in select distinct s.library_id from public.season_ratings s join public.library l on l.id = s.library_id
           where l.section = 'tv' and s.run_key is distinct from '1970-01-01'::timestamptz
             and not exists (select 1 from public.logs g where g.library_id = s.library_id and g.run_key = s.run_key)
             and not (l.rewatch and l.status in ('playing', 'backlog') and s.run_key is not distinct from l.run_started_at) loop
    perform public.adopt_stray_ratings(x.library_id);
  end loop;
end $$;
