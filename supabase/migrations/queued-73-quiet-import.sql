-- Queued · imported titles stay quiet.
-- A title that comes in already "watching" with a start date in the past (an import from MyShows, AppSheet…)
-- no longer posts "started" to the feed and Telegram. Starting something in the app sets today's date, so it still posts.
-- Safe to run more than once.

create or replace function public.activity_from_library() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.private then delete from public.activity where library_id = new.id; return new; end if;
  if new.status = 'playing' and (tg_op = 'INSERT' or old.status is distinct from 'playing')
     and (new.started_on is null or new.started_on >= current_date - 1) then
    insert into public.activity (user_id, library_id, title_id, kind, section, platform, format, coop_with, season, seasons_label)
    values (new.user_id, new.id, new.title_id, 'started', new.section, new.platform, new.format, new.coop_with,
            case when new.section = 'tv' then coalesce(new.plan_seasons[1], new.plan_from) end,
            case when new.section = 'tv' then
              case when new.plan_seasons is not null or new.plan_from is not null then public.seasons_label('seasons', new.plan_from, new.plan_to, new.plan_seasons)
                   else 'Full series' end end);
  end if;
  return new;
end $$;
