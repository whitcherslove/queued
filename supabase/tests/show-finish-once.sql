\set ON_ERROR_STOP 1
-- A show: seasons 1–3 out (2 episodes each). Seasons 1, 2 logged long ago; now watching season 3.
begin;
insert into auth.users (id, email) values ('a7100000-0000-0000-0000-000000000001','s@x') on conflict do nothing;
select set_config('app.uid', 'a7100000-0000-0000-0000-000000000001', true);
insert into public.titles (id, kind, source, source_id, title, data) values ('b7100000-0000-0000-0000-000000000001','tv','tmdb','rop','Rings','{"status":"Returning Series"}');
insert into public.title_seasons (title_id, season, name, episodes) values
 ('b7100000-0000-0000-0000-000000000001',1,'S1','[{"n":1,"air_date":"2022-09-01"},{"n":2,"air_date":"2022-09-08"}]'),
 ('b7100000-0000-0000-0000-000000000001',2,'S2','[{"n":1,"air_date":"2024-08-01"},{"n":2,"air_date":"2024-08-08"}]'),
 ('b7100000-0000-0000-0000-000000000001',3,'S3','[{"n":1,"air_date":"2026-11-01"},{"n":2,"air_date":"2026-11-08"}]');
insert into public.library (id, user_id, title_id, section, status, plan_seasons, plan_from, plan_to, run_started_at)
 values ('c7100000-0000-0000-0000-000000000001','a7100000-0000-0000-0000-000000000001','b7100000-0000-0000-0000-000000000001','tv','playing','{3}',3,3, now() - interval '3 days');
insert into public.logs (library_id, scope, season_from, season_to, seasons, watched_at, tier) values
 ('c7100000-0000-0000-0000-000000000001','season',1,1,'{1}','2023-06-19','fine'),
 ('c7100000-0000-0000-0000-000000000001','season',2,2,'{2}','2024-08-08','filth');
insert into public.season_ratings (library_id, season, tier, rated_at, run_key) values
 ('c7100000-0000-0000-0000-000000000001',1,'fine','2023-06-20','1970-01-01'), ('c7100000-0000-0000-0000-000000000001',2,'filth','2024-08-09','1970-01-01');
delete from public.activity where library_id = 'c7100000-0000-0000-0000-000000000001';

\echo '--- 1) last episode of season 3 → one "finished · Season 3" post'
insert into public.episode_marks (user_id, library_id, season, episode, watched_at) values
 ('a7100000-0000-0000-0000-000000000001','c7100000-0000-0000-0000-000000000001',3,1,now()), ('a7100000-0000-0000-0000-000000000001','c7100000-0000-0000-0000-000000000001',3,2,now());
select kind, seasons_label, tier from public.activity where library_id = 'c7100000-0000-0000-0000-000000000001' order by created_at;

\echo '--- 2) the entry written twice (double tap / Home + card) → one entry, still the first viewing, no new post'
select (public.add_show_log('c7100000-0000-0000-0000-000000000001', '{"scope":"season","season_from":3,"season_to":3,"seasons":[3]}')).id = (public.add_show_log('c7100000-0000-0000-0000-000000000001', '{"scope":"season","season_from":3,"season_to":3,"seasons":[3]}')).id as same_entry;
select count(*) as entries, count(distinct run_key) as viewings from public.logs where library_id = 'c7100000-0000-0000-0000-000000000001';
select count(*) as posts from public.activity where library_id = 'c7100000-0000-0000-0000-000000000001' and kind = 'finished';

\echo '--- 3) season 3 rating → on its post; the overall My take → not on the feed'
insert into public.season_ratings (library_id, season, tier, score, rated_at, run_key) values ('c7100000-0000-0000-0000-000000000001',3,'filth',0.5,current_date,'1970-01-01');
update public.library set tier = 'awesome', score = 4 where id = 'c7100000-0000-0000-0000-000000000001';
select seasons_label, tier, score from public.activity where library_id = 'c7100000-0000-0000-0000-000000000001' and kind = 'finished';

\echo '--- 4) a multi-season journal entry for a show → no post'
select (public.add_show_log('c7100000-0000-0000-0000-000000000001', '{"scope":"seasons","season_from":1,"season_to":3,"seasons":[1,2,3],"watched_at":"2026-12-09T10:00:00Z"}')).scope;
select count(*) as posts from public.activity where library_id = 'c7100000-0000-0000-0000-000000000001' and kind = 'finished';
delete from public.logs where library_id = 'c7100000-0000-0000-0000-000000000001' and scope = 'seasons';

\echo '--- 5) ratings left on a viewing that is gone → move to the viewing they belong to (newer wins)'
insert into public.season_ratings (library_id, season, tier, score, rated_at, run_key) values
 ('c7100000-0000-0000-0000-000000000001',1,'fine',2.5,current_date,'2026-12-09T19:32:44.513Z'), ('c7100000-0000-0000-0000-000000000001',2,'filth',1.5,current_date,'2026-12-09T19:32:44.513Z');
update public.logs set watched_at = watched_at + interval '1 second' where library_id = 'c7100000-0000-0000-0000-000000000001' and season_from = 3;
select season, tier, score, run_key = '1970-01-01' as first_viewing from public.season_ratings where library_id = 'c7100000-0000-0000-0000-000000000001' order by season, run_key;

\echo '--- 6) unmark the last episode → the fresh season post goes away'
delete from public.episode_marks where library_id = 'c7100000-0000-0000-0000-000000000001' and season = 3 and episode = 2;
select count(*) as posts from public.activity where library_id = 'c7100000-0000-0000-0000-000000000001' and kind = 'finished';

\echo '--- 7) a rewatch in progress: its season ratings stay with it (not "stray")'
update public.library set rewatch = true, status = 'playing', run_started_at = now() where id = 'c7100000-0000-0000-0000-000000000001';
insert into public.season_ratings (library_id, season, tier, rated_at, run_key) select 'c7100000-0000-0000-0000-000000000001',1,'ten',current_date, run_started_at from public.library where id = 'c7100000-0000-0000-0000-000000000001';
update public.logs set watched_at = watched_at + interval '1 second' where library_id = 'c7100000-0000-0000-0000-000000000001' and season_from = 1;
select count(*) as rewatch_ratings_kept from public.season_ratings r join public.library l on l.id = r.library_id where r.library_id = 'c7100000-0000-0000-0000-000000000001' and r.run_key = l.run_started_at;

\echo '--- 8) movies still post as before'
insert into public.titles (id, kind, source, source_id, title) values ('b7100000-0000-0000-0000-000000000002','movie','tmdb','mv','Film');
insert into public.library (id, user_id, title_id, section, status) values ('c7100000-0000-0000-0000-000000000002','a7100000-0000-0000-0000-000000000001','b7100000-0000-0000-0000-000000000002','movies','done');
insert into public.logs (library_id, watched_at, tier, score) values ('c7100000-0000-0000-0000-000000000002', now(), 'ten', 5);
select kind, tier from public.activity where library_id = 'c7100000-0000-0000-0000-000000000002';
rollback;
