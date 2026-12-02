CREATE TABLE IF NOT EXISTS "topic_tag_overrides" (
    "tag" TEXT NOT NULL,
    "label" TEXT,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "topic_tag_overrides_pkey" PRIMARY KEY ("tag")
);
