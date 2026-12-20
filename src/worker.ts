import pg from "pg";
import prisma, { getDatabaseUrl } from "./lib/prisma";
import { dueUpdateDay } from "./lib/dailySchedule";
import { enqueueUpdates, WORKER_LOCK } from "./lib/updateQueue";
import { processUpdateTask, finishJobIfReady } from "./lib/updateProcessor";
import { runGroupTagLoops } from "./lib/groupTags/worker";

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function main() {
  const lock = new pg.Client({ connectionString: getDatabaseUrl(), keepAlive: true });
  // Loss of this session means loss of ownership: terminate before doing more work.
  lock.on("error", () => process.exit(1));
  await lock.connect();
  while (!(await lock.query("SELECT pg_try_advisory_lock($1) AS acquired", [WORKER_LOCK])).rows[0].acquired) {
    console.info("[Worker] Another worker owns the global lock; standing by");
    await pause(10000);
  }
  console.info("[Worker] Global lock acquired. Daily schedule: 03:00 UTC+7");
  let stopping = false;
  process.on("SIGTERM", () => { stopping = true; });
  process.on("SIGINT", () => { stopping = true; });
  const pulse = async () => {
    await lock.query("SELECT 1");
    const until = new Date(Date.now() + 90000);
    await prisma.apiCooldown.upsert({ where: { key: "worker-heartbeat" }, create: { key: "worker-heartbeat", until }, update: { until } });
  };
  const timer = setInterval(() => { void pulse().catch(() => process.exit(1)); }, 15000);
  await pulse();
  // Group tags (embeddings + AI check) use the local GPU, so they run beside the stats queue instead of blocking it.
  const groupTags = runGroupTagLoops(() => stopping);
  try {
    while (!stopping) {
      const day = dueUpdateDay();
      if (day && process.env.DAILY_UPDATES_ENABLED !== "false") await enqueueUpdates("DAILY", undefined, day);
      const job = await prisma.updateJob.findFirst({ where: { status: { in: ["QUEUED", "RUNNING"] } }, orderBy: { createdAt: "asc" } });
      if (job) {
        await prisma.updateJob.update({ where: { id: job.id }, data: { status: "RUNNING" } });
        const task = await prisma.updateTask.findFirst({ where: { jobId: job.id, status: "QUEUED", availableAt: { lte: new Date() } }, orderBy: [{ updatedAt: "asc" }, { id: "asc" }] });
        if (task) await processUpdateTask(task);
        await finishJobIfReady(job.id);
      }
      await pause(2000);
    }
  } finally {
    stopping = true;
    await groupTags;
    clearInterval(timer);
    await prisma.$disconnect();
    await lock.end();
  }
}
main().catch(error => { console.error("[Worker] Fatal", error); process.exit(1); });
