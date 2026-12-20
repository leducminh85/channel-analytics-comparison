-- A halfvec(1024) is just over the TOAST threshold; keeping it inline in the row saves a second lookup per
-- video when a tag is compared with a whole group. Applies to rows written from now on (existing rows were
-- rewritten by hand with VACUUM FULL).
ALTER TABLE "video_embeddings" ALTER COLUMN "vec" SET STORAGE PLAIN;
ALTER TABLE "tag_embeddings" ALTER COLUMN "vec" SET STORAGE PLAIN;
ALTER TABLE "group_tags" ALTER COLUMN "vec" SET STORAGE PLAIN;
