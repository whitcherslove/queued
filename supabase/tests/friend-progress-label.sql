\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('a4444444-4444-4444-4444-444444444444','n@x') on conflict do nothing;
insert into public.titles (id, kind, source, source_id, title, data) values ('b4400000-0000-0000-0000-000000000001','tv','tmdb','ahs','AHS','{"status":"Returning Series"}');
insert into public.title_seasons (title_id, season, name, episodes) select 'b4400000-0000-0000-0000-000000000001', n, 'S'||n, '[{"n":1,"air_date":"2015-01-01"},{"n":2,"air_date":"2015-01-08"},{"n":3,"air_date":"2015-01-15"}]' from generate_series(1,13) n;
insert into public.library (id, user_id, title_id, section, status, plan_seasons, plan_from, plan_to) values ('c4400000-0000-0000-0000-000000000001','a4444444-4444-4444-4444-444444444444','b4400000-0000-0000-0000-000000000001','tv','playing',(select array_agg(x) from generate_series(1,13) x),1,13);
-- all marked, season 10 tapped last
insert into public.episode_marks (user_id, library_id, season, episode, watched_at) select 'a4444444-4444-4444-4444-444444444444','c4400000-0000-0000-0000-000000000001', s, e, case when s = 10 then now() else now() - interval '1 hour' end from generate_series(1,13) s, generate_series(1,3) e;
select 'all watched' k, public.lib_progress('c4400000-0000-0000-0000-000000000001');
delete from public.episode_marks where library_id = 'c4400000-0000-0000-0000-000000000001' and season = 13 and episode = 3;
select 'one left' k, public.lib_progress('c4400000-0000-0000-0000-000000000001');
rollback;
