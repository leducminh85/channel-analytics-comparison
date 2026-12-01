CREATE TABLE IF NOT EXISTS "topic_backfill_logs" (
    "id" SERIAL NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "level" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "channel" TEXT,
    "videoId" TEXT,
    "title" TEXT,
    "tags" TEXT,

    CONSTRAINT "topic_backfill_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "topic_backfill_logs_createdAt_idx" ON "topic_backfill_logs"("createdAt");
