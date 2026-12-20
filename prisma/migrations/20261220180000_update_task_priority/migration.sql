-- Work someone is waiting for (a channel just added, one channel refreshed by hand) goes ahead of the daily run.
ALTER TABLE "update_tasks" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0;

-- A daily run gets its own job even while an earlier one is still retrying (enqueueUpdates). This index made
-- that insert fail, which would stop the worker at 03:00. Enqueueing is already serialized by a lock.
DROP INDEX IF EXISTS "one_active_update_job";
