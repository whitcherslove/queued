-- Queued · check: where do shows have doubled entries or ratings? Read-only, changes nothing.
-- Put your email in the first line and run it in Supabase → SQL Editor. Send back the result (or "No rows").
with me as (select id from auth.users where lower(email) = lower('sumbelka14@gmail.com')),
lib as (select l.*, t.title as name from public.library l join public.titles t on t.id = l.title_id where l.user_id = (select id from me) and l.section = 'tv'),
ent as (select g.*, lib.name, public.log_season_set(g.scope, g.season_from, g.season_to, g.seasons) as ss from public.logs g join lib on lib.id = g.library_id)
-- 1) one season in two or more entries of the same viewing
select 'same season twice in one viewing' as problem, e.name as show, 'season ' || s as what,
       count(*) as n, string_agg(to_char(e.watched_at, 'YYYY-MM-DD') || coalesce(' ' || e.tier, '') || case when e.dropped then ' dropped' else '' end, ', ' order by e.watched_at) as details
from ent e cross join lateral unnest(coalesce(e.ss, array[0])) s
where not e.dropped
group by e.name, e.library_id, e.run_key, s having count(*) > 1
union all
-- 2) entries of one show written within 10 minutes of each other
select 'entries written together', a.name, to_char(a.created_at, 'YYYY-MM-DD HH24:MI'), count(*) + 1,
       string_agg(coalesce(b.scope, '') || ' ' || coalesce(array_to_string(b.ss, ','), 'all') || coalesce(' ' || b.tier, ''), '; ')
from ent a join ent b on b.library_id = a.library_id and b.id > a.id and b.created_at between a.created_at - interval '10 minutes' and a.created_at + interval '10 minutes'
group by a.name, a.id, a.created_at
union all
-- 3) shows split into three or more viewings
select 'many viewings', e.name, count(distinct e.run_key) || ' viewings', count(*),
       string_agg(to_char(e.watched_at, 'YYYY-MM-DD') || ' ' || coalesce(array_to_string(e.ss, ','), 'all') || case when e.rewatch then ' rewatch' else '' end || coalesce(' ' || e.tier, ''), ', ' order by e.watched_at)
from ent e group by e.name, e.library_id having count(distinct e.run_key) >= 3
union all
-- 4) a season rated under a viewing that has no entries (a stray rating) while not rewatching now
select 'stray season rating', lib.name, 'season ' || r.season || ' · ' || to_char(r.run_key, 'YYYY-MM-DD'), 1, coalesce(r.tier, '') || ' ' || coalesce(r.score::text, '')
from public.season_ratings r join lib on lib.id = r.library_id
where r.run_key <> '1970-01-01' and not exists (select 1 from public.logs g where g.library_id = r.library_id and g.run_key = r.run_key)
  and not (lib.rewatch and lib.status in ('playing', 'backlog') and r.run_key = lib.run_started_at)
union all
-- 5) "finished · Season N" posted twice for the same show and season within a week
select 'feed post twice', lib.name, coalesce(a.seasons_label, 'season ' || a.season), count(*),
       string_agg(to_char(a.created_at, 'YYYY-MM-DD HH24:MI') || coalesce(' ' || a.tier, ''), ', ' order by a.created_at)
from public.activity a join lib on lib.id = a.library_id
where a.kind = 'finished'
group by lib.name, a.library_id, a.season, a.seasons_label, date_trunc('week', a.created_at) having count(*) > 1
order by 1, 2;
