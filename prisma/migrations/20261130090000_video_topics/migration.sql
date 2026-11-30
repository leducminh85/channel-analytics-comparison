ALTER TABLE "channel_videos"
  ADD COLUMN "topicStatus" TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "topicSource" TEXT,
  ADD COLUMN "topicModel" TEXT,
  ADD COLUMN "topicError" TEXT,
  ADD COLUMN "topicAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "topicAnalyzedAt" TIMESTAMP(3);
CREATE INDEX "channel_videos_channelId_topicStatus_idx" ON "channel_videos"("channelId", "topicStatus");

CREATE TABLE "video_topic_tags" (
  "videoId" TEXT NOT NULL REFERENCES "channel_videos"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "category" TEXT NOT NULL,
  "tag" TEXT NOT NULL,
  CONSTRAINT "video_topic_tags_pkey" PRIMARY KEY ("videoId", "category", "tag")
);
CREATE INDEX "video_topic_tags_category_tag_idx" ON "video_topic_tags"("category", "tag");

CREATE TABLE "topic_tasks" (
  "channelId" TEXT PRIMARY KEY REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "heartbeatAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "processed" INTEGER NOT NULL DEFAULT 0,
  "error" TEXT
);
CREATE INDEX "topic_tasks_status_availableAt_idx" ON "topic_tasks"("status", "availableAt");
