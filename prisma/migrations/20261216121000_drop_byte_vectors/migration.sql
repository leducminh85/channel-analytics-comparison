-- Embeddings now live in halfvec columns only (copied over before this migration ran).
DELETE FROM "video_embeddings" WHERE "vec" IS NULL;
ALTER TABLE "video_embeddings" DROP COLUMN "vector", ALTER COLUMN "vec" SET NOT NULL;
ALTER TABLE "group_tags" DROP COLUMN "vector";
