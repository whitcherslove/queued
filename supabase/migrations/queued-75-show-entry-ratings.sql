-- Queued · a show's journal entry gets the right rating when it's written.
-- 1) An entry for ONE season written with no rating takes that season's rating of the same viewing
--    (you rated the season before its last episode was ticked: the entry used to stay unrated).
--    If the season has no rating in this viewing, a rating given with the entry (a rewatch's My take)
--    becomes that season's rating too — one source of truth for both.
-- 2) Once: finished rewatches whose entry stayed unrated get the rating they had —
--    the newest entry of a show is its My take; an older one-season entry takes its season's rating of that viewing.
-- Safe to run more than once.

create or replace function public.add_show_log(lid uuid, p jsonb) returns public.logs language plpgsql set search_path = public as $$
declare lib record; rk timestamptz; want int[]; hit public.logs; res public.logs; t text; sc numeric; sr record;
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
  t := p->>'tier'; sc := (p->>'score')::numeric;
  if cardinality(want) = 1 then
    select * into sr from public.season_ratings where library_id = lid and season = want[1] and run_key = rk;
    if sr.library_id is not null and (sr.tier is not null or sr.score is not null) then
      t := sr.tier; sc := sr.score;               -- the season's own rating of this viewing wins
    elsif t is not null or sc is not null then
      insert into public.season_ratings (library_id, season, run_key, tier, score, rated_at)
      values (lid, want[1], rk, t, sc, current_date)
      on conflict (library_id, season, run_key) do update set tier = excluded.tier, score = excluded.score;
    end if;
  end if;
  insert into public.logs (library_id, scope, season_from, season_to, seasons, watched_at, tier, score, rewatch)
  values (lid, coalesce(p->>'scope', 'show'), (p->>'season_from')::int, (p->>'season_to')::int,
          case when jsonb_typeof(p->'seasons') = 'array' then (select array_agg(x::int) from jsonb_array_elements_text(p->'seasons') x) end,
          coalesce((p->>'watched_at')::timestamptz, now()), t, sc, coalesce((p->>'rewatch')::boolean, false))
  returning * into res;
  return res;
end $$;
grant execute on function public.add_show_log(uuid, jsonb) to authenticated;

-- 2) once, quietly (no feed, no Telegram): unrated rewatch entries
begin;
set local session_replication_role = replica;
-- a) a one-season rewatch entry → its season's rating of that viewing
update public.logs g set tier = r.tier, score = r.score
from public.season_ratings r, public.library l
where l.id = g.library_id and l.section = 'tv' and g.rewatch and not g.dropped and g.tier is null and g.score is null
  and cardinality(public.log_season_set(g.scope, g.season_from, g.season_to, g.seasons)) = 1
  and r.library_id = g.library_id and r.season = (public.log_season_set(g.scope, g.season_from, g.season_to, g.seasons))[1]
  and r.run_key = g.run_key and (r.tier is not null or r.score is not null);
-- b) the show's newest entry, a finished rewatch of several seasons / the whole show → the show's My take
update public.logs g set tier = l.tier, score = l.score
from public.library l
where l.id = g.library_id and l.section = 'tv' and l.status = 'done' and not l.rewatch
  and g.rewatch and not g.dropped and g.tier is null and g.score is null and (l.tier is not null or l.score is not null)
  and coalesce(cardinality(public.log_season_set(g.scope, g.season_from, g.season_to, g.seasons)), 0) <> 1
  and g.id = (select x.id from public.logs x where x.library_id = l.id and not x.dropped order by x.watched_at desc, x.created_at desc limit 1);
commit;
