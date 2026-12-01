-- Queued · checks (run on a test database): no double feed entries on Watched → rating, season → rating → plan entry. Rolls back.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('a5555555-5555-5555-5555-555555555555','d@x') on conflict do nothing;
insert into public.profiles (id, display_name) values ('a5555555-5555-5555-5555-555555555555','Dup') on conflict (id) do nothing;
insert into public.titles (id, kind, source, source_id, title) values ('b5000000-0000-0000-0000-000000000001','movie','tmdb','m1','Movie'),('b5000000-0000-0000-0000-000000000002','tv','tmdb','s1','Show') on conflict do nothing;
insert into public.title_seasons (title_id, season, name, episodes) values ('b5000000-0000-0000-0000-000000000002',1,'S1','[{"n":1,"air_date":"2024-01-01"},{"n":2,"air_date":"2024-01-08"}]') on conflict do nothing;
insert into public.library (id, user_id, title_id, section, status) values
 ('c5000000-0000-0000-0000-000000000001','a5555555-5555-5555-5555-555555555555','b5000000-0000-0000-0000-000000000001','movies','done'),
 ('c5000000-0000-0000-0000-000000000002','a5555555-5555-5555-5555-555555555555','b5000000-0000-0000-0000-000000000002','tv','playing');
-- 1) movie: Watched (no rating yet) → nothing; then rate → one entry; change the rating → still one
insert into public.logs (id, user_id, library_id, watched_at) values ('d5000000-0000-0000-0000-000000000001','a5555555-5555-5555-5555-555555555555','c5000000-0000-0000-0000-000000000001',now());
select 'movie after Watched' k, count(*) from public.activity where library_id = 'c5000000-0000-0000-0000-000000000001';
update public.logs set tier = 'awesome', score = 4 where id = 'd5000000-0000-0000-0000-000000000001';
update public.logs set tier = 'ten', score = 5 where id = 'd5000000-0000-0000-0000-000000000001';
select 'movie after rating twice' k, count(*), max(tier) from public.activity where library_id = 'c5000000-0000-0000-0000-000000000001';
-- 2) a rewatch the same day: a second entry (it's a second viewing)
insert into public.logs (user_id, library_id, watched_at, tier, rewatch) values ('a5555555-5555-5555-5555-555555555555','c5000000-0000-0000-0000-000000000001',now(),'fine',true);
select 'movie + rewatch' k, count(*) from public.activity where library_id = 'c5000000-0000-0000-0000-000000000001';
-- 3) show: last episode of season 1 today → one "finished · Season 1" (no rating); rate the season → same entry gets it;
--    the plan's entry (Season 1, no rating) takes over the same entry — still one
insert into public.episode_marks (user_id, library_id, season, episode, watched_at) values ('a5555555-5555-5555-5555-555555555555','c5000000-0000-0000-0000-000000000002',1,1,now()),('a5555555-5555-5555-5555-555555555555','c5000000-0000-0000-0000-000000000002',1,2,now());
select 'season finished' k, string_agg(kind || ':' || coalesce(tier,'-'), ',') from public.activity where library_id = 'c5000000-0000-0000-0000-000000000002';
insert into public.season_ratings (user_id, library_id, season, tier, score) values ('a5555555-5555-5555-5555-555555555555','c5000000-0000-0000-0000-000000000002',1,'awesome',4);
select 'season rated' k, string_agg(kind || ':' || coalesce(tier,'-'), ',') from public.activity where library_id = 'c5000000-0000-0000-0000-000000000002';
insert into public.logs (user_id, library_id, scope, season_from, season_to, seasons, watched_at, tier) values ('a5555555-5555-5555-5555-555555555555','c5000000-0000-0000-0000-000000000002','season',1,1,'{1}',now(),null);
select 'plan entry' k, string_agg(kind || ':' || coalesce(tier,'-') || ':' || coalesce(seasons_label,''), ',') from public.activity where library_id = 'c5000000-0000-0000-0000-000000000002';
rollback;
