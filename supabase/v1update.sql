-- ── NEW TABLES ONLY — safe to run on existing database ──────────────

-- Online players (heartbeat from Roblox)
create table if not exists online_players (
  id           uuid primary key default gen_random_uuid(),
  user_id      bigint not null,
  username     text not null,
  account_age  int default 0,
  flags        int default 0,
  game_name    text,
  place_id     text,
  job_id       text,
  joined_at    timestamptz not null default now(),
  last_seen    timestamptz not null default now()
);

create unique index if not exists online_players_user_job
  on online_players(user_id, job_id);

create index if not exists online_players_last_seen_idx
  on online_players(last_seen desc);

-- Pending commands (kick/ban queue polled by Roblox)
create table if not exists pending_commands (
  id           uuid primary key default gen_random_uuid(),
  place_id     text,
  user_id      bigint not null,
  username     text,
  command      text not null,
  reason       text,
  duration_hrs numeric,
  issued_by    text,
  executed     boolean not null default false,
  created_at   timestamptz not null default now()
);

-- Ensure `place_id` exists on tables for older DBs that lack the column
ALTER TABLE IF EXISTS bans ADD COLUMN IF NOT EXISTS place_id text;
ALTER TABLE IF EXISTS admins ADD COLUMN IF NOT EXISTS place_id text;
ALTER TABLE IF EXISTS admins ADD COLUMN IF NOT EXISTS api_key text;
ALTER TABLE IF EXISTS pending_commands ADD COLUMN IF NOT EXISTS place_id text;
ALTER TABLE IF EXISTS fingerprints ADD COLUMN IF NOT EXISTS place_id text;
ALTER TABLE IF EXISTS online_players ADD COLUMN IF NOT EXISTS place_id text;
ALTER TABLE IF EXISTS logs ADD COLUMN IF NOT EXISTS place_id text;

create index if not exists pending_commands_place_id_idx on pending_commands(place_id);

create index if not exists pending_commands_exec_idx
  on pending_commands(executed, created_at desc);

-- Add updated_at index to bans for fast unban polling
create index if not exists bans_updated_at_idx
  on bans(updated_at desc);

-- Safely convert existing bans uniqueness to per-place uniqueness.
-- This will drop any existing UNIQUE index on only user_id and create
-- a composite UNIQUE index on (user_id, place_id) so upserts can use
-- onConflict: 'user_id,place_id'. The block is tolerant to missing
-- objects and will not fail if indexes are absent.
DO $$
DECLARE
  idx RECORD;
BEGIN
  FOR idx IN SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'bans' LOOP
    -- find unique indexes that reference only user_id (not the composite)
    IF idx.indexdef ~* 'UNIQUE' AND idx.indexdef ~* '\(user_id\)' AND NOT (idx.indexdef ~* '\(user_id,\s*place_id\)') THEN
      EXECUTE format('DROP INDEX IF EXISTS %I', idx.indexname);
    END IF;
  END LOOP;
  -- create composite unique index for per-place bans
  EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS bans_user_place_unique_idx ON bans(user_id, place_id)';
EXCEPTION WHEN others THEN
  -- swallow errors to keep migration idempotent on older DBs
  RAISE NOTICE 'Could not adjust bans unique index: %', SQLERRM;
END$$;

-- Fingerprints table (store device/browser fingerprints from Roblox servers)
create table if not exists fingerprints (
  user_id     bigint,
  place_id    text,
  fingerprint jsonb,
  timestamp   timestamptz not null default now(),
  primary key (user_id, place_id)
);

create index if not exists fingerprints_timestamp_idx
  on fingerprints(timestamp desc);
create index if not exists fingerprints_place_id_idx
  on fingerprints(place_id);

-- Ensure admin api_key index
CREATE UNIQUE INDEX IF NOT EXISTS admins_api_key_idx ON admins(api_key);

-- Security configs table removed: configuration is now kept in the
-- project's SecurityConfig ModuleScript instead of being stored server-side.
-- If you need to reintroduce DB-backed configs, re-add the create table
-- and index statements above.