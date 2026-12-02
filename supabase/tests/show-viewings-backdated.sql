-- Queued · checks (run on a test database): an entry added "Watched before" lands in the right viewing. Rolls back.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('a3333333-3333-3333-3333-333333333333','b@x') on conflict do nothing;
insert into public.titles (id, kind, source, source_id, title, data) values ('b3300000-0000-0000-0000-000000000001','tv','tmdb','bb','Nine Seasons','{"status":"Returning Series"}') on conflict do nothing;
insert into public.title_seasons (title_id, season, name, episodes) select 'b3300000-0000-0000-0000-000000000001', n, 'S'||n, '[]' from generate_series(1,9) n on conflict do nothing;
insert into public.library (id, user_id, title_id, section, status) values ('c3300000-0000-0000-0000-000000000001','a3333333-3333-3333-3333-333333333333','b3300000-0000-0000-0000-000000000001','tv','done');
-- what was there before: 6 and 7 in 2023, a rewatch of 1–7 in 2024, then 8 and 9
insert into public.logs (user_id, library_id, scope, seasons, season_from, season_to, watched_at, tier, rewatch) values
 ('a3333333-3333-3333-3333-333333333333','c3300000-0000-0000-0000-000000000001','season','{6}',6,6,'2023-06-21','awesome',false),
 ('a3333333-3333-3333-3333-333333333333','c3300000-0000-0000-0000-000000000001','season','{7}',7,7,'2023-10-14','fine',false),
 ('a3333333-3333-3333-3333-333333333333','c3300000-0000-0000-0000-000000000001','seasons','{1,2,3,4,5,6,7}',1,7,'2024-09-30','awesome',true),
 ('a3333333-3333-3333-3333-333333333333','c3300000-0000-0000-0000-000000000001','season','{8}',8,8,'2025-08-31','fine',false),
 ('a3333333-3333-3333-3333-333333333333','c3300000-0000-0000-0000-000000000001','season','{9}',9,9,'2026-11-06','fine',false);
insert into public.season_ratings (user_id, library_id, season, tier, rated_at, run_key)
 select 'a3333333-3333-3333-3333-333333333333','c3300000-0000-0000-0000-000000000001', 8, 'fine', '2025-08-31', run_key from public.logs where library_id = 'c3300000-0000-0000-0000-000000000001' and season_from = 8;
-- now: "Watched before" Seasons 1–5 in 2021
insert into public.logs (user_id, library_id, scope, seasons, season_from, season_to, watched_at, tier, rewatch) values
 ('a3333333-3333-3333-3333-333333333333','c3300000-0000-0000-0000-000000000001','seasons','{1,2,3,4,5}',1,5,'2021-09-05','ten',false);
select to_char(watched_at,'YYYY-MM-DD') at, array_to_string(seasons, ',') s, rewatch, case when run_key = '1970-01-01' then '1st' else '2nd ' || to_char(run_key,'YYYY-MM-DD') end v
from public.logs where library_id = 'c3300000-0000-0000-0000-000000000001' order by watched_at;
select 'S8 rating viewing', case when run_key = '1970-01-01' then '1st' else '2nd' end from public.season_ratings where library_id = 'c3300000-0000-0000-0000-000000000001';
insert into public.logs (user_id, library_id, scope, seasons, season_from, season_to, watched_at, tier) values ('a3333333-3333-3333-3333-333333333333','c3300000-0000-0000-0000-000000000001','season','{10}',10,10,now(),null);
select 'S10 goes to', case when run_key = '1970-01-01' then '1st' else '2nd' end from public.logs where library_id = 'c3300000-0000-0000-0000-000000000001' and season_from = 10;
rollback;
