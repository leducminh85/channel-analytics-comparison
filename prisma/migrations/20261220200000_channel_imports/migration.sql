-- Links the user asked to add to a group. The worker adds them one by one, so the page can be closed meanwhile.
CREATE TABLE "channel_imports" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "message" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "channel_imports_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "channel_imports_groupId_url_key" ON "channel_imports"("groupId", "url");
CREATE INDEX "channel_imports_status_createdAt_idx" ON "channel_imports"("status", "createdAt");
ALTER TABLE "channel_imports" ADD CONSTRAINT "channel_imports_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "compare_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
