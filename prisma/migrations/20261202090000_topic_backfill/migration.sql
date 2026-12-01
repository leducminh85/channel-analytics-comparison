CREATE TABLE "topic_backfill" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "startHour" INTEGER NOT NULL DEFAULT 0,
    "endHour" INTEGER NOT NULL DEFAULT 5,
    "perChannel" INTEGER NOT NULL DEFAULT 50,
    "gridSize" INTEGER NOT NULL DEFAULT 2,
    "forceUntil" TIMESTAMP(3),
    "lastBatchAt" TIMESTAMP(3),
    "lastError" TEXT,
    "processed" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "topic_backfill_pkey" PRIMARY KEY ("id")
);
