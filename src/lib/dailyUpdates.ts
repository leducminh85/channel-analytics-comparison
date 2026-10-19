import { randomUUID } from "node:crypto";
import prisma from "@/lib/prisma";
import { dueUpdateDay } from "./dailySchedule";
import { runAllChannelUpdates } from "./channelOperations";

declare global {
  var dailyUpdateTimer: ReturnType<typeof setInterval> | undefined;
}

// A durable lease prevents duplicate runs across server instances. Interrupted
// runs can resume after 10 minutes; fresh channel statistics are skipped.
export function startDailyUpdates() {
  if (process.env.DAILY_UPDATES_ENABLED === "false" || globalThis.dailyUpdateTimer) return;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    const day = dueUpdateDay();
    if (!day) return;
    busy = true;
    const runId = randomUUID();
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    try {
      const claimed = await prisma.$queryRaw<{ day: string }[]>`
        INSERT INTO daily_update_runs (day, status, run_id, started_at, heartbeat_at)
        VALUES (${day}, 'RUNNING', ${runId}, NOW(), NOW())
        ON CONFLICT (day) DO UPDATE SET status = 'RUNNING', run_id = EXCLUDED.run_id,
          started_at = NOW(), heartbeat_at = NOW(), completed_at = NULL, summary = NULL
        WHERE daily_update_runs.status = 'RUNNING'
          AND daily_update_runs.heartbeat_at < NOW() - INTERVAL '10 minutes'
        RETURNING day`;
      if (!claimed.length) return;
      console.info("[DailyUpdate] Starting 03:00 Asia/Ho_Chi_Minh run", day);
      heartbeat = setInterval(() => {
        void prisma.$executeRaw`UPDATE daily_update_runs SET heartbeat_at = NOW()
          WHERE day = ${day} AND run_id = ${runId}`.catch(error => console.error("[DailyUpdate] Heartbeat failed", error));
      }, 30000);
      heartbeat.unref();
      try {
        const result = await runAllChannelUpdates(true);
        const status = result.failed.length ? "PARTIAL" : "COMPLETED";
        await prisma.$executeRaw`UPDATE daily_update_runs SET status = ${status},
          completed_at = NOW(), heartbeat_at = NOW(), summary = ${JSON.stringify(result)}::jsonb
          WHERE day = ${day} AND run_id = ${runId}`;
        console.info("[DailyUpdate] Finished", day, status, JSON.stringify(result));
      } catch (error) {
        const summary = JSON.stringify({ error: error instanceof Error ? error.message.slice(0, 500) : "Update failed" });
        await prisma.$executeRaw`UPDATE daily_update_runs SET status = 'FAILED', completed_at = NOW(),
          summary = ${summary}::jsonb WHERE day = ${day} AND run_id = ${runId}`;
        console.error("[DailyUpdate] Failed", day, error);
      }
    } catch (error) {
      console.error("[DailyUpdate] Scheduler error", error);
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      busy = false;
    }
  };
  globalThis.dailyUpdateTimer = setInterval(() => { void tick(); }, 30000);
  globalThis.dailyUpdateTimer.unref();
  console.info("[DailyUpdate] Enabled: 03:00 Asia/Ho_Chi_Minh, checks every 30s");
}
