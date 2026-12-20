-- pgvector: similarity is computed inside Postgres instead of loading every vector into Node.
CREATE EXTENSION IF NOT EXISTS vector;

-- Video embeddings move from raw Float32 bytes to halfvec (2 KB a video instead of 4 KB).
ALTER TABLE "video_embeddings" ADD COLUMN "vec" halfvec(1024);

-- One embedding per distinct tag text, shared by every group that uses the same words.
CREATE TABLE "tag_embeddings" (
    "key" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "vec" halfvec(1024) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tag_embeddings_pkey" PRIMARY KEY ("key")
);

-- vec: the tag's working vector (its text, nudged by the owner's own picks); threshold: the score a video
-- needs, from level (1 loose .. 5 strict) and the vector's spread over a random video sample.
ALTER TABLE "group_tags" ADD COLUMN "vec" halfvec(1024),
ADD COLUMN "level" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN "threshold" DOUBLE PRECISION;

-- The AI check is gone: nothing waits for review any more.
DELETE FROM "group_video_tags" WHERE "state" = 'REVIEW';
UPDATE "group_tags" SET "matchedAt" = NULL;
