-- Queued · checks (run on a test database): a show watched four times gets four viewings. Rolls back.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('a6666666-6666-6666-6666-666666666666','m@x') on conflict do nothing;
insert into public.titles (id, kind, source, source_id, title, data) values ('b6000000-0000-0000-0000-000000000009','tv','tmdb','fr','Friends','{"status":"Ended"}') on conflict do nothing;
insert into public.library (id, user_id, title_id, section, status, rewatch, run_started_at) values ('c6000000-0000-0000-0000-000000000009','a6666666-6666-6666-6666-666666666666','b6000000-0000-0000-0000-000000000009','tv','playing',true,'2026-11-01T00:00:00Z');
set local session_replication_role = replica;   -- old data: written before the trigger existed
insert into public.logs (user_id, library_id, scope, seasons, season_from, season_to, watched_at, rewatch) values
 ('a6666666-6666-6666-6666-666666666666','c6000000-0000-0000-0000-000000000009','seasons','{1,2,3}',1,3,'2015-05-01',false),
 ('a6666666-6666-6666-6666-666666666666','c6000000-0000-0000-0000-000000000009','show',null,null,null,'2016-01-01',false),
 ('a6666666-6666-6666-6666-666666666666','c6000000-0000-0000-0000-000000000009','seasons','{1,2,3,4,5}',1,5,'2020-03-01',true),
 ('a6666666-6666-6666-6666-666666666666','c6000000-0000-0000-0000-000000000009','show',null,null,null,'2020-09-01',true),
 ('a6666666-6666-6666-6666-666666666666','c6000000-0000-0000-0000-000000000009','show',null,null,null,'2023-06-01',true),
 ('a6666666-6666-6666-6666-666666666666','c6000000-0000-0000-0000-000000000009','season','{1}',1,1,'2026-11-10',true);
set local session_replication_role = origin;
\i /home/claude/queued/supabase/migrations/queued-59-show-viewings.sql
select to_char(watched_at,'YYYY-MM-DD') at, scope, rewatch, to_char(run_key,'YYYY-MM-DD') run from public.logs where library_id = 'c6000000-0000-0000-0000-000000000009' order by watched_at;
-- a new entry during the rewatch gets the rewatch's key
insert into public.logs (user_id, library_id, scope, seasons, season_from, season_to, watched_at, rewatch) values ('a6666666-6666-6666-6666-666666666666','c6000000-0000-0000-0000-000000000009','season','{2}',2,2,now(),true);
select 'new entry' k, to_char(run_key,'YYYY-MM-DD') from public.logs where library_id = 'c6000000-0000-0000-0000-000000000009' order by watched_at desc limit 1;
rollback;
