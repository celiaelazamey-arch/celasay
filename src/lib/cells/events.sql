-- Cloudflare D1 reference schema for the cell runtime (contract.ts).
-- NOTE: this is NOT a Supabase migration — do not move it to
-- supabase/migrations/ (that set is locked at 8 Postgres migrations).
-- Append-only event log.
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,            -- idempotency key
  trace_id TEXT NOT NULL,         -- random UUID, never derived from user identity
  cell TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,          -- metadata only, no secrets
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_cell_ts ON events(cell, ts);
CREATE INDEX IF NOT EXISTS idx_events_trace ON events(trace_id);

CREATE TABLE IF NOT EXISTS cells (
  id TEXT PRIMARY KEY, version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','canary','quarantined','disabled'))
);

CREATE TABLE IF NOT EXISTS providers (
  id TEXT PRIMARY KEY, health INTEGER NOT NULL DEFAULT 1,
  weight REAL NOT NULL DEFAULT 1.0, cooldown_until INTEGER NOT NULL DEFAULT 0
);
