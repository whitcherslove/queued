\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('a8888888-8888-8888-8888-888888888889','m@x') on conflict do nothing;
insert into public.titles (id, kind, source, source_id, title, runtime, data) values ('b8800000-0000-0000-0000-000000000001','tv','tmdb','mm','M',null,'{"status":"Ended"}');
insert into public.title_seasons (title_id, season, name, episodes) values ('b8800000-0000-0000-0000-000000000001',1,'S1',
 '[{"n":1,"air_date":"2020-01-01","runtime":60},{"n":2,"air_date":"2020-01-02","runtime":58},{"n":3,"air_date":"2020-01-03","runtime":null},{"n":4,"air_date":"2020-01-04","runtime":62}]');
insert into public.library (id, user_id, title_id, section, status) values ('c8800000-0000-0000-0000-000000000001','a8888888-8888-8888-8888-888888888889','b8800000-0000-0000-0000-000000000001','tv','playing');
insert into public.episode_marks (user_id, library_id, season, episode, watched_at) select 'a8888888-8888-8888-8888-888888888889','c8800000-0000-0000-0000-000000000001',1,e,now() from generate_series(1,4) e;
set local app.uid = 'a8888888-8888-8888-8888-888888888889';
select string_agg(minutes::text || '@S' || season || 'E' || episode, ',' order by episode), count(distinct library_id) from public.my_marks_detail(now() - interval '1 day', now() + interval '1 day');
select count(*) as outside from public.my_marks_detail(now() + interval '1 day', now() + interval '2 days');
rollback;
