-- Lumo Bites: saved "events found online" lists, one row per city.
-- Run this once in the Supabase SQL editor.
create table if not exists city_event_lists (
  city_key text primary key,            -- e.g. 'louisville-ky'
  city text not null,
  state text,
  events jsonb not null default '[]'::jsonb,
  refreshed_at timestamptz not null default now(),
  last_attempt_at timestamptz not null default now(),
  last_status text
);

alter table city_event_lists enable row level security;

notify pgrst, 'reload schema';
