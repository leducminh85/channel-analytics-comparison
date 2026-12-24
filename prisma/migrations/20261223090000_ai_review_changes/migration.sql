-- Marks night-review verdicts that flipped the daytime sorting, so the owner can see and undo them.
ALTER TABLE "group_video_tags" ADD COLUMN "aiChanged" BOOLEAN NOT NULL DEFAULT false;

-- Verdicts saved before this column: the daytime sorting had the video in when its score reached the bar
-- (title-word matches are never reviewed).
UPDATE "group_video_tags" g SET "aiChanged" = (g."state" = 'MATCH') <> (g."score" >= t."threshold")
FROM "group_tags" t WHERE t."id" = g."tagId" AND g."source" = 'AI' AND t."threshold" IS NOT NULL;
