\set ON_ERROR_STOP 1
-- The whole-series rating (My take) goes into the last season's post — only for ended shows you've finished, within 14 days.
begin;
insert into auth.users (id, email) values ('a7700000-0000-0000-0000-000000000001','s@x') on conflict do nothing;
select set_config('app.uid', 'a7700000-0000-0000-0000-000000000001', true);
insert into public.titles (id, kind, source, source_id, title, data) values
 ('b7700000-0000-0000-0000-000000000001','tv','tmdb','e1','Ended show','{"status":"Ended","seasons":[{"n":0},{"n":1},{"n":2},{"n":3},{"n":4}]}'),
 ('b7700000-0000-0000-0000-000000000002','tv','tmdb','e2','Running show','{"status":"Returning Series","seasons":[{"n":1},{"n":2}]}'),
 ('b7700000-0000-0000-0000-000000000003','tv','tmdb','e3','Mini series','{"status":"Ended","seasons":[{"n":1}]}');
insert into public.library (id, user_id, title_id, section, status) values
 ('c7700000-0000-0000-0000-000000000001','a7700000-0000-0000-0000-000000000001','b7700000-0000-0000-0000-000000000001','tv','playing'),
 ('c7700000-0000-0000-0000-000000000002','a7700000-0000-0000-0000-000000000001','b7700000-0000-0000-0000-000000000002','tv','playing'),
 ('c7700000-0000-0000-0000-000000000003','a7700000-0000-0000-0000-000000000001','b7700000-0000-0000-0000-000000000003','tv','playing');
-- season posts (as the app makes them): Season 3 a month ago, Season 4 today; the others today
insert into public.activity (user_id, library_id, title_id, kind, section, season, seasons_label, tier, created_at) values
 ('a7700000-0000-0000-0000-000000000001','c7700000-0000-0000-0000-000000000001','b7700000-0000-0000-0000-000000000001','finished','tv',3,'Season 3','fine', now() - interval '30 days'),
 ('a7700000-0000-0000-0000-000000000001','c7700000-0000-0000-0000-000000000001','b7700000-0000-0000-0000-000000000001','finished','tv',4,'Season 4','fine', now() - interval '1 hour'),
 ('a7700000-0000-0000-0000-000000000001','c7700000-0000-0000-0000-000000000002','b7700000-0000-0000-0000-000000000002','finished','tv',2,'Season 2','awesome', now() - interval '1 hour'),
 ('a7700000-0000-0000-0000-000000000001','c7700000-0000-0000-0000-000000000003','b7700000-0000-0000-0000-000000000003','finished','tv',1,'Season 1','fine', now() - interval '1 hour');

\echo '--- 1) ended show finished, My take "Awesome" → the Season 4 post gets it (not Season 3)'
update public.library set status = 'done' where id = 'c7700000-0000-0000-0000-000000000001';
update public.library set tier = 'awesome', score = 4 where id = 'c7700000-0000-0000-0000-000000000001';
select seasons_label, tier, show_tier, show_score, show_single from public.activity where library_id = 'c7700000-0000-0000-0000-000000000001' order by created_at;

\echo '--- 2) My take changed → the same post follows; removed → removed'
update public.library set tier = 'ten', score = 5 where id = 'c7700000-0000-0000-0000-000000000001';
select show_tier, show_score from public.activity where library_id = 'c7700000-0000-0000-0000-000000000001' and season = 4;
update public.library set tier = null, score = null where id = 'c7700000-0000-0000-0000-000000000001';
select show_tier, show_score from public.activity where library_id = 'c7700000-0000-0000-0000-000000000001' and season = 4;

\echo '--- 3) My take set while still watching, then the show is finished → added when it becomes "Watched"'
update public.library set status = 'playing' where id = 'c7700000-0000-0000-0000-000000000001';
update public.library set tier = 'fine', score = 3 where id = 'c7700000-0000-0000-0000-000000000001';
select show_tier as while_watching from public.activity where library_id = 'c7700000-0000-0000-0000-000000000001' and season = 4;
update public.library set status = 'done' where id = 'c7700000-0000-0000-0000-000000000001';
select show_tier as after_finishing from public.activity where library_id = 'c7700000-0000-0000-0000-000000000001' and season = 4;

\echo '--- 4) a running show → nothing'
update public.library set status = 'done', tier = 'ten', score = 5 where id = 'c7700000-0000-0000-0000-000000000002';
select show_tier from public.activity where library_id = 'c7700000-0000-0000-0000-000000000002';

\echo '--- 5) a one-season show → one rating, labelled Series'
update public.library set status = 'done', tier = 'awesome', score = 4 where id = 'c7700000-0000-0000-0000-000000000003';
select tier, show_tier, show_single from public.activity where library_id = 'c7700000-0000-0000-0000-000000000003';

\echo '--- 6) the post is older than 14 days → left alone'
update public.activity set created_at = now() - interval '20 days' where library_id = 'c7700000-0000-0000-0000-000000000001' and season = 4;
update public.library set tier = 'filth', score = 1 where id = 'c7700000-0000-0000-0000-000000000001';
select show_tier as stays_fine from public.activity where library_id = 'c7700000-0000-0000-0000-000000000001' and season = 4;

\echo '--- 7) the feed returns the series rating'
select title, seasons_label, tier, show_tier, show_single from public.activity_feed(40, null) where title in ('Mini series') ;
rollback;
