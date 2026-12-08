\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('a6969696-6969-6969-6969-696969696969','air@x') on conflict do nothing;
insert into public.titles (id, kind, source, source_id, title, data) values ('b6900000-0000-0000-0000-000000000001','tv','tmdb','air1','Airing','{"status":"Returning Series"}');
insert into public.title_seasons (title_id, season, name, episodes) values
 ('b6900000-0000-0000-0000-000000000001',1,'S1','[{"n":1,"air_date":"2024-01-01"},{"n":2,"air_date":"2024-01-08"}]'),
 ('b6900000-0000-0000-0000-000000000001',2,'S2',('[{"n":1,"air_date":"2026-11-01"},{"n":2,"air_date":"2026-11-08"},{"n":3,"air_date":"' || (current_date + 7) || '"}]')::jsonb);
insert into public.library (id, user_id, title_id, section, status) values ('c6900000-0000-0000-0000-000000000001','a6969696-6969-6969-6969-696969696969','b6900000-0000-0000-0000-000000000001','tv','playing');
-- old wrong entry for the airing season (as the previous rule made it) → removed by the cleanup
insert into public.activity (user_id, library_id, title_id, kind, section, season, seasons_label, created_at)
 values ('a6969696-6969-6969-6969-696969696969','c6900000-0000-0000-0000-000000000001','b6900000-0000-0000-0000-000000000001','finished','tv',2,'Season 2',now() - interval '2 days');
\i /tmp/m69.sql
select 'old wrong entry left' k, count(*) from public.activity where library_id = 'c6900000-0000-0000-0000-000000000001' and kind = 'finished';
insert into public.episode_marks (user_id, library_id, season, episode, watched_at) select 'a6969696-6969-6969-6969-696969696969','c6900000-0000-0000-0000-000000000001',1,e,now() from generate_series(1,2) e;
select 'season 1 done (fully aired)' k, string_agg(seasons_label, ',') from public.activity where library_id = 'c6900000-0000-0000-0000-000000000001' and kind = 'finished';
insert into public.episode_marks (user_id, library_id, season, episode, watched_at) select 'a6969696-6969-6969-6969-696969696969','c6900000-0000-0000-0000-000000000001',2,e,now() from generate_series(1,2) e;
select 'caught up on airing season 2' k, string_agg(seasons_label, ',' order by seasons_label) from public.activity where library_id = 'c6900000-0000-0000-0000-000000000001' and kind = 'finished';
rollback;
