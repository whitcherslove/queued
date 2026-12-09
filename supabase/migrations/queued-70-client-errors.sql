-- Queued · When a screen breaks on someone's phone, the app sends us what broke (message, where, version).
-- You can only add your own reports; reading them is for the admin in the SQL Editor. Safe to run more than once.
create table if not exists public.client_errors (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  message text, stack text, component text, screen text, version text, agent text
);
alter table public.client_errors enable row level security;
drop policy if exists "client_errors: add own" on public.client_errors;
create policy "client_errors: add own" on public.client_errors for insert to authenticated with check (user_id = auth.uid());
grant insert on public.client_errors to authenticated;
create index if not exists client_errors_created on public.client_errors (created_at desc);

-- keep it small: older than 60 days goes away whenever a new one arrives
create or replace function public.client_errors_trim() returns trigger language plpgsql security definer set search_path = public as $$
begin delete from public.client_errors where created_at < now() - interval '60 days'; return null; end $$;
drop trigger if exists client_errors_trim on public.client_errors;
create trigger client_errors_trim after insert on public.client_errors for each statement execute function public.client_errors_trim();
