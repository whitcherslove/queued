\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('a7777777-7777-7777-7777-777777777777','c@x') on conflict do nothing;
insert into public.titles (id, kind, source, source_id, title, data) values ('b7700000-0000-0000-0000-000000000001','tv','tmdb','cm','CM','{"status":"Returning Series"}');
insert into public.title_seasons (title_id, season, name, episodes) select 'b7700000-0000-0000-0000-000000000001', n, 'S'||n, '[{"n":1,"air_date":"2015-01-01"},{"n":2,"air_date":"2015-01-08"}]' from generate_series(1,3) n;
insert into public.library (id, user_id, title_id, section, status, plan_seasons, plan_from, plan_to) values ('c7700000-0000-0000-0000-000000000001','a7777777-7777-7777-7777-777777777777','b7700000-0000-0000-0000-000000000001','tv','playing','{3}',3,3);
insert into public.episode_marks (user_id, library_id, season, episode, watched_at) select 'a7777777-7777-7777-7777-777777777777','c7700000-0000-0000-0000-000000000001', s, e, now() from generate_series(1,2) s, generate_series(1,2) e;
select 'before S3' k, public.lib_progress('c7700000-0000-0000-0000-000000000001');
insert into public.episode_marks (user_id, library_id, season, episode, watched_at) values ('a7777777-7777-7777-7777-777777777777','c7700000-0000-0000-0000-000000000001',3,1,now());
select 'S3E1 seen' k, public.lib_progress('c7700000-0000-0000-0000-000000000001');
rollback;
