\set ON_ERROR_STOP 1
-- An import (MyShows): shows arrive already watched / watching / dropped, with past dates. Nothing goes to the feed.
begin;
insert into auth.users (id, email) values ('a7300000-0000-0000-0000-000000000001','m@x') on conflict do nothing;
select set_config('app.uid', 'a7300000-0000-0000-0000-000000000001', true);
insert into public.titles (id, kind, source, source_id, title, data) values
 ('b7300000-0000-0000-0000-000000000001','tv','tmdb','q1','Watching one','{"status":"Returning Series","seasons":[{"n":1,"air_date":"2020-01-01"},{"n":2,"air_date":"2021-01-01"}]}'),
 ('b7300000-0000-0000-0000-000000000002','tv','tmdb','q2','Finished one','{"status":"Ended","seasons":[{"n":1,"air_date":"2015-01-01"}]}'),
 ('b7300000-0000-0000-0000-000000000003','tv','tmdb','q3','Dropped one','{"status":"Ended","seasons":[{"n":1,"air_date":"2012-01-01"}]}'),
 ('b7300000-0000-0000-0000-000000000004','tv','tmdb','q4','Started today','{"status":"Ended","seasons":[{"n":1,"air_date":"2012-01-01"}]}');

\echo '--- 1) imported as "watching", started in 2020 → no "started" post'
insert into public.library (id, user_id, title_id, section, status, run_started_at, started_on, tier, score)
 values ('c7300000-0000-0000-0000-000000000001','a7300000-0000-0000-0000-000000000001','b7300000-0000-0000-0000-000000000001','tv','playing','2019-12-31','2020-01-01','ten',5);
insert into public.episode_marks (user_id, library_id, season, episode, watched_at) values
 ('a7300000-0000-0000-0000-000000000001','c7300000-0000-0000-0000-000000000001',1,1,'2020-01-01T12:00Z'),
 ('a7300000-0000-0000-0000-000000000001','c7300000-0000-0000-0000-000000000001',1,2,'2020-01-08T12:00Z');
select count(*) as posts from public.activity where library_id = 'c7300000-0000-0000-0000-000000000001';

\echo '--- 2) imported as finished (entry dated by the last episode) → no post'
insert into public.library (id, user_id, title_id, section, status, tier, score)
 values ('c7300000-0000-0000-0000-000000000002','a7300000-0000-0000-0000-000000000001','b7300000-0000-0000-0000-000000000002','tv','done','awesome',4);
insert into public.episode_marks (user_id, library_id, season, episode, watched_at) values
 ('a7300000-0000-0000-0000-000000000001','c7300000-0000-0000-0000-000000000002',1,1,'2015-01-01T12:00Z');
insert into public.logs (library_id, scope, watched_at, tier, score) values ('c7300000-0000-0000-0000-000000000002','show','2015-01-01T12:00Z','awesome',4);
select count(*) as posts from public.activity where library_id = 'c7300000-0000-0000-0000-000000000002';

\echo '--- 3) imported as dropped (old entry) → no post'
insert into public.library (id, user_id, title_id, section, status)
 values ('c7300000-0000-0000-0000-000000000003','a7300000-0000-0000-0000-000000000001','b7300000-0000-0000-0000-000000000003','tv','dropped');
insert into public.logs (library_id, scope, season_from, season_to, seasons, watched_at, dropped) values ('c7300000-0000-0000-0000-000000000003','season',1,1,'{1}','2012-02-01T12:00Z',true);
select count(*) as posts from public.activity where library_id = 'c7300000-0000-0000-0000-000000000003';

\echo '--- 4) started in the app today → still posts "started"'
insert into public.library (id, user_id, title_id, section, status, run_started_at, started_on)
 values ('c7300000-0000-0000-0000-000000000004','a7300000-0000-0000-0000-000000000001','b7300000-0000-0000-0000-000000000004','tv','backlog', now(), null);
update public.library set status = 'playing', started_on = current_date where id = 'c7300000-0000-0000-0000-000000000004';
select kind, seasons_label from public.activity where library_id = 'c7300000-0000-0000-0000-000000000004';

\echo '--- 5) no start date at all (old rows) → posts as before'
update public.library set status = 'backlog' where id = 'c7300000-0000-0000-0000-000000000003';
update public.library set status = 'playing', started_on = null where id = 'c7300000-0000-0000-0000-000000000003';
select kind from public.activity where library_id = 'c7300000-0000-0000-0000-000000000003';
rollback;
