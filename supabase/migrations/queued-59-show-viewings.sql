-- Queued · shows can be watched any number of times: every journal entry knows which viewing it belongs to
-- (run_key = that viewing's start; '1970-01-01' = the first viewing). Safe to run more than once.
alter table public.logs add column if not exists run_key timestamptz;

-- from now on: a show's new entry belongs to the viewing going on (a rewatch → its start; else the first viewing)
create or replace function public.logs_run_key() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.run_key is null and exists (select 1 from public.library where id = new.library_id and section = 'tv') then
    new.run_key := case when new.rewatch then coalesce(public.current_run_key(new.library_id), '1970-01-01') else '1970-01-01' end;
    -- a rewatch entry written while no rewatch is going on (e.g. "Watched before"): its own viewing, keyed by its date
    if new.rewatch and new.run_key = '1970-01-01' then new.run_key := new.watched_at; end if;
  end if;
  return new;
end $$;
drop trigger if exists logs_run_key on public.logs;
create trigger logs_run_key before insert on public.logs for each row execute function public.logs_run_key();

-- once, for the shows' existing entries:
--  · not a rewatch → the first viewing
--  · a rewatch entry of the rewatch going on now → that rewatch
--  · older rewatch entries → grouped: each "whole show" entry closes a rewatch; the season entries before it belong to it
do $$
declare r record; k timestamptz; lib uuid := null;
begin
  update public.logs g set run_key = '1970-01-01'
  from public.library l where l.id = g.library_id and l.section = 'tv' and g.run_key is null and not g.rewatch;
  update public.logs g set run_key = l.run_started_at
  from public.library l where l.id = g.library_id and l.section = 'tv' and g.run_key is null and g.rewatch
    and l.rewatch and l.run_started_at is not null and g.watched_at >= l.run_started_at;
  for r in select g.id, g.library_id, g.watched_at, g.scope from public.logs g join public.library l on l.id = g.library_id
           where l.section = 'tv' and g.run_key is null and g.rewatch order by g.library_id, g.watched_at loop
    if lib is distinct from r.library_id then lib := r.library_id; k := null; end if;
    if k is null then k := r.watched_at; end if;           -- a new rewatch starts with its first entry
    update public.logs set run_key = k where id = r.id;
    if r.scope = 'show' then k := null; end if;           -- the whole show finished → this rewatch is closed
  end loop;
end $$;
