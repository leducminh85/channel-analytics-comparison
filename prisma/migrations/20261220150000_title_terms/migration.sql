-- Words and two-word phrases seen in video titles, embedded once each, so a topic typed in Vietnamese finds
-- the English words that mean the same ("Bạn gái" -> girlfriend).
CREATE TABLE "title_terms" (
    "term" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "vec" halfvec(1024) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "title_terms_pkey" PRIMARY KEY ("term")
);
ALTER TABLE "title_terms" ALTER COLUMN "vec" SET STORAGE PLAIN;

-- The tag's name and those words as one title regex.
ALTER TABLE "group_tags" ADD COLUMN "pattern" TEXT;
