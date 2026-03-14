-- ═══════════════════════════════════════════════════════════════════
--  CHL Secure Dashboard — Supabase Schema
--  Run this in: Supabase → SQL Editor → New Query → Run
-- ═══════════════════════════════════════════════════════════════════

-- Enable UUID extension
create extension if not exists "pgcrypto";

-- ── ADMINS ──────────────────────────────────────────────────────────
create table if not exists admins (
  id                     uuid primary key default gen_random_uuid(),
  email                  text unique not null,
  username               text unique not null,
  place_id               text,
  password_hash          text not null,
  role                   text not null default 'admin',
  -- role options: 'owner', 'admin', 'moderator'
  is_verified            boolean not null default false,
  verification_code      text,
  verification_expires   timestamptz,
  reset_code             text,
  reset_expires          timestamptz,
  api_key                text unique,   -- personal API key for settings page
  last_login             timestamptz,
  created_at             timestamptz not null default now()
);

-- ── LOGS ────────────────────────────────────────────────────────────
create table if not exists logs (
  id           uuid primary key default gen_random_uuid(),
  type         text not null,
  -- types: join, leave, ban, kick, unban, exploit, chat,
  --        chat_violation, alt_detection, gui_injection,
  --        screening_kick, screening_warn, server_start, server_stop
  player_name  text,
  player_id    bigint,
  account_age  int,
  message      text,
  details      jsonb,
  game_name    text,
  place_id     text,
  job_id       text,
  created_at   timestamptz not null default now()
);

-- Index for fast filtering
create index if not exists logs_type_idx        on logs(type);
create index if not exists logs_player_id_idx   on logs(player_id);
create index if not exists logs_created_at_idx  on logs(created_at desc);
create index if not exists logs_game_idx        on logs(game_name);

-- ── BANS ────────────────────────────────────────────────────────────
create table if not exists bans (
  id           uuid primary key default gen_random_uuid(),
  place_id     text,
  user_id      bigint not null,
  username     text,
  reason       text not null,
  banned_by    text not null default 'system',   -- admin username or 'system'
  is_permanent boolean not null default true,
  expires_at   timestamptz,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists bans_user_id_idx   on bans(user_id);
create index if not exists bans_is_active_idx on bans(is_active);
create index if not exists bans_place_id_idx   on bans(place_id);

-- Per-place unique ban: ensure a user can be banned per `place_id` (tenant)
create unique index if not exists bans_user_place_unique_idx on bans(user_id, place_id);

-- ── AUTO-UPDATE updated_at ──────────────────────────────────────────
create or replace function update_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger bans_updated_at
  before update on bans
  for each row execute function update_updated_at();

-- ── SECURITY CONFIGS (removed)
-- The `security_configs` table has been removed: configuration is now
-- managed in the game's SecurityConfig ModuleScript rather than stored
-- server-side. If you need to restore this table, re-add the block below.

-- ── ROW LEVEL SECURITY (optional, enable if needed) ─────────────────
-- alter table admins enable row level security;
-- alter table logs   enable row level security;
-- alter table bans   enable row level security;