CREATE TABLE IF NOT EXISTS "daily_update_runs" (
  "day" TEXT PRIMARY KEY,
  "status" TEXT NOT NULL,
  "run_id" TEXT NOT NULL,
  "started_at" TIMESTAMPTZ NOT NULL,
  "heartbeat_at" TIMESTAMPTZ NOT NULL,
  "completed_at" TIMESTAMPTZ,
  "summary" JSONB
);
