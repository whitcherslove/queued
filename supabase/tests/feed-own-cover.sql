\set ON_ERROR_STOP 1
-- The feed shows the cover the author picked in Edit details; without one, the title's own cover.
begin;
insert into auth.users (id, email) values ('a7400000-0000-0000-0000-000000000001','me@x') on conflict do nothing;
select set_config('app.uid', 'a7400000-0000-0000-0000-000000000001', true);
insert into public.titles (id, kind, source, source_id, title, poster_url, backdrop_url) values
 ('b7400000-0000-0000-0000-000000000001','book','hardcover','d1','Dune Messiah','https://default/cover.jpg','https://default/bg.jpg'),
 ('b7400000-0000-0000-0000-000000000002','book','hardcover','d2','Children of Dune','https://default/cover2.jpg',null);
insert into public.library (id, user_id, title_id, section, status, overrides) values
 ('c7400000-0000-0000-0000-000000000001','a7400000-0000-0000-0000-000000000001','b7400000-0000-0000-0000-000000000001','books','playing','{"poster_url":"https://mine/orange.jpg","title":"Dune Messiah"}'),
 ('c7400000-0000-0000-0000-000000000002','a7400000-0000-0000-0000-000000000001','b7400000-0000-0000-0000-000000000002','books','playing','{}');
insert into public.activity (user_id, library_id, title_id, kind, section) values
 ('a7400000-0000-0000-0000-000000000001','c7400000-0000-0000-0000-000000000001','b7400000-0000-0000-0000-000000000001','finished','books'),
 ('a7400000-0000-0000-0000-000000000001','c7400000-0000-0000-0000-000000000002','b7400000-0000-0000-0000-000000000002','finished','books');
\echo '--- own cover for Dune Messiah (background stays the default), default cover for Children of Dune'
select title, poster_url, backdrop_url from public.activity_feed(40, null) where title in ('Dune Messiah','Children of Dune') order by title;
rollback;
