CREATE TABLE "update_jobs" (
 "id" TEXT PRIMARY KEY, "status" TEXT NOT NULL DEFAULT 'QUEUED', "source" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "completedAt" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "one_active_update_job" ON "update_jobs" ((1)) WHERE "status" IN ('QUEUED','RUNNING');
CREATE TABLE "update_tasks" (
 "id" TEXT PRIMARY KEY, "jobId" TEXT NOT NULL REFERENCES "update_jobs"("id") ON DELETE CASCADE,
 "channelId" TEXT NOT NULL, "stage" TEXT NOT NULL DEFAULT 'STATS', "status" TEXT NOT NULL DEFAULT 'QUEUED',
 "pageToken" TEXT NOT NULL DEFAULT '', "playlistId" TEXT, "metricCursor" TEXT NOT NULL DEFAULT '',
 "fullUpdate" BOOLEAN NOT NULL DEFAULT true, "statsComplete" BOOLEAN NOT NULL DEFAULT false,
 "processed" INTEGER NOT NULL DEFAULT 0, "attempts" INTEGER NOT NULL DEFAULT 0,
 "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "error" TEXT
);
CREATE UNIQUE INDEX "update_tasks_jobId_channelId_key" ON "update_tasks"("jobId","channelId");
CREATE INDEX "update_tasks_status_availableAt_idx" ON "update_tasks"("status","availableAt");
CREATE TABLE "update_schedule" ("day" TEXT PRIMARY KEY, "jobId" TEXT NOT NULL);
CREATE TABLE "api_cooldowns" ("key" TEXT PRIMARY KEY, "until" TIMESTAMP(3) NOT NULL);
