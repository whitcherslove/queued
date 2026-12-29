\set ON_ERROR_STOP 1
-- A show's journal entry gets the right rating when it's written (add_show_log), and old unrated rewatch entries are repaired.
begin;
insert into auth.users (id, email) values ('a7500000-0000-0000-0000-000000000001','r@x') on conflict do nothing;
select set_config('app.uid', 'a7500000-0000-0000-0000-000000000001', true);
insert into public.titles (id, kind, source, source_id, title, data) values
 ('b7500000-0000-0000-0000-000000000001','tv','tmdb','r1','Show','{"status":"Ended","seasons":[{"n":1,"air_date":"2015-01-01"},{"n":2,"air_date":"2016-01-01"},{"n":3,"air_date":"2017-01-01"}]}');
insert into public.library (id, user_id, title_id, section, status)
 values ('c7500000-0000-0000-0000-000000000001','a7500000-0000-0000-0000-000000000001','b7500000-0000-0000-0000-000000000001','tv','playing');

\echo '--- 1) season 2 rated first, then finished → its entry carries that rating'
insert into public.season_ratings (library_id, season, run_key, tier, score) values ('c7500000-0000-0000-0000-000000000001', 2, '1970-01-01', 'awesome', 4);
select scope, seasons, tier, score, rewatch from public.add_show_log('c7500000-0000-0000-0000-000000000001', '{"scope":"season","season_from":2,"season_to":2,"seasons":[2],"tier":null,"score":null}');

\echo '--- 2) a rewatch of seasons 1–2 finishes with My take "10/10" → the entry is this rewatch''s, rated 10/10'
update public.library set status = 'playing', rewatch = true, run_started_at = '2026-11-01T10:00Z' where id = 'c7500000-0000-0000-0000-000000000001';
select scope, seasons, tier, score, rewatch, run_key from public.add_show_log('c7500000-0000-0000-0000-000000000001', '{"scope":"seasons","season_from":1,"season_to":2,"seasons":[1,2],"tier":"ten","score":5,"rewatch":true}');

\echo '--- 3) a one-season rewatch (season 3) with My take "Awesome", season unrated in this rewatch → entry and season rating both Awesome'
update public.library set run_started_at = '2026-12-01T10:00Z' where id = 'c7500000-0000-0000-0000-000000000001';
select scope, seasons, tier, score from public.add_show_log('c7500000-0000-0000-0000-000000000001', '{"scope":"season","season_from":3,"season_to":3,"seasons":[3],"tier":"awesome","score":4,"rewatch":true}');
select season, run_key, tier, score from public.season_ratings where library_id = 'c7500000-0000-0000-0000-000000000001' and season = 3;

\echo '--- 4) the same call again (double tap) → the same entry, nothing new'
select count(*) as entries_for_s3 from (select public.add_show_log('c7500000-0000-0000-0000-000000000001', '{"scope":"season","season_from":3,"season_to":3,"seasons":[3],"tier":"ten","score":5,"rewatch":true}')) x;
select count(*) as logs_s3 from public.logs where library_id = 'c7500000-0000-0000-0000-000000000001' and seasons = '{3}';
select tier from public.season_ratings where library_id = 'c7500000-0000-0000-0000-000000000001' and season = 3;

\echo '--- 5) a season already rated in this viewing keeps its own rating, even if My take differs'
insert into public.season_ratings (library_id, season, run_key, tier, score) values ('c7500000-0000-0000-0000-000000000001', 1, '2026-12-01T10:00Z', 'fine', 3);
select tier, score from public.add_show_log('c7500000-0000-0000-0000-000000000001', '{"scope":"season","season_from":1,"season_to":1,"seasons":[1],"tier":"ten","score":5,"rewatch":true}');
select tier, score from public.season_ratings where library_id = 'c7500000-0000-0000-0000-000000000001' and season = 1 and run_key = '2026-12-01T10:00Z';
rollback;

\echo '--- 6) repair of old entries (data committed, the migration run, then cleaned up)'
insert into auth.users (id, email) values ('a7500000-0000-0000-0000-000000000002','q@x') on conflict do nothing;
select set_config('app.uid', 'a7500000-0000-0000-0000-000000000002', false);
insert into public.titles (id, kind, source, source_id, title, data) values
 ('b7500000-0000-0000-0000-000000000002','tv','tmdb','r2','Old show','{"status":"Ended","seasons":[{"n":1,"air_date":"2015-01-01"},{"n":2,"air_date":"2016-01-01"}]}');
insert into public.library (id, user_id, title_id, section, status, tier, score)
 values ('c7500000-0000-0000-0000-000000000002','a7500000-0000-0000-0000-000000000002','b7500000-0000-0000-0000-000000000002','tv','done','ten',5);
insert into public.logs (library_id, scope, season_from, season_to, seasons, watched_at, tier, score, rewatch) values
 ('c7500000-0000-0000-0000-000000000002','show',null,null,null,'2020-01-01T12:00Z','fine',3,false),
 ('c7500000-0000-0000-0000-000000000002','show',null,null,null,'2024-01-01T12:00Z',null,null,true),     -- an older rewatch: stays as it is
 ('c7500000-0000-0000-0000-000000000002','season',2,2,'{2}','2026-06-01T12:00Z',null,null,true),      -- one-season rewatch: from its season rating
 ('c7500000-0000-0000-0000-000000000002','show',null,null,null,'2026-12-01T12:00Z',null,null,true);     -- the newest: My take
-- the one-season rewatch's season rating, under that viewing's key (as the app keeps it)
insert into public.season_ratings (library_id, season, run_key, tier, score)
 select library_id, 2, run_key, 'awesome', 4 from public.logs where library_id = 'c7500000-0000-0000-0000-000000000002' and scope = 'season';
\i supabase/migrations/queued-75-show-entry-ratings.sql
select to_char(watched_at, 'YYYY-MM-DD') as day, scope, rewatch, tier, score from public.logs where library_id = 'c7500000-0000-0000-0000-000000000002' order by watched_at;
set session_replication_role = replica;
delete from public.season_ratings where library_id = 'c7500000-0000-0000-0000-000000000002';
delete from public.logs where library_id = 'c7500000-0000-0000-0000-000000000002';
delete from public.library where id = 'c7500000-0000-0000-0000-000000000002';
delete from public.titles where id = 'b7500000-0000-0000-0000-000000000002';
set session_replication_role = origin;
