-- CreateTable
CREATE TABLE "video_embeddings" (
    "videoId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "vector" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "video_embeddings_pkey" PRIMARY KEY ("videoId")
);

-- CreateTable
CREATE TABLE "group_tags" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "vector" BYTEA,
    "refMean" DOUBLE PRECISION,
    "refSd" DOUBLE PRECISION,
    "matchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "group_tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_video_tags" (
    "tagId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "state" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "group_video_tags_pkey" PRIMARY KEY ("tagId","videoId")
);

-- CreateIndex
CREATE UNIQUE INDEX "group_tags_groupId_name_key" ON "group_tags"("groupId", "name");

-- CreateIndex
CREATE INDEX "group_video_tags_tagId_state_idx" ON "group_video_tags"("tagId", "state");

-- CreateIndex
CREATE INDEX "group_video_tags_state_updatedAt_idx" ON "group_video_tags"("state", "updatedAt");

-- CreateIndex
CREATE INDEX "group_video_tags_videoId_idx" ON "group_video_tags"("videoId");

-- AddForeignKey
ALTER TABLE "video_embeddings" ADD CONSTRAINT "video_embeddings_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "channel_videos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_tags" ADD CONSTRAINT "group_tags_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "compare_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_video_tags" ADD CONSTRAINT "group_video_tags_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "group_tags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_video_tags" ADD CONSTRAINT "group_video_tags_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "channel_videos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
