import { randomUUID } from "node:crypto";
import prisma from "./prisma";

export const ENQUEUE_LOCK = 430030;
export const WORKER_LOCK = 430031;

// Serialize enqueueing; each daily run needs fresh tasks even if yesterday is still running.
export async function enqueueUpdates(source: string, channelIds?: string[], day?: string, videosOnly = false) {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ENQUEUE_LOCK})`;
    if (day) {
      const scheduled = await tx.updateSchedule.findUnique({ where: { day } });
      if (scheduled) return { jobId: scheduled.jobId, joined: true };
    }
    let job = day ? null : await tx.updateJob.findFirst({
      where: { status: { in: ["QUEUED", "RUNNING"] } }, orderBy: { createdAt: "asc" },
    });
    const joined = Boolean(job);
    if (!job) job = await tx.updateJob.create({ data: { id: randomUUID(), source } });
    const channels = await tx.channel.findMany({ where: channelIds ? { id: { in: channelIds } } : {}, select: { id: true } });
    // Named channels: someone is waiting. They go first, and their video list before the paced VidIQ numbers.
    const priority = channelIds ? 1 : 0;
    await tx.updateTask.createMany({ data: channels.map(channel => ({
      id: randomUUID(), jobId: job.id, channelId: channel.id, stage: videosOnly || priority ? "VIDEOS" : "STATS", fullUpdate: !videosOnly, priority,
    })), skipDuplicates: true });
    if (priority) await tx.updateTask.updateMany({ where: {
      jobId: job.id, channelId: { in: channels.map(c => c.id) }, status: "QUEUED", priority: 0,
    }, data: { priority } });
    // Upgrade video-only requests without discarding their saved video checkpoints.
    if (!videosOnly) await tx.updateTask.updateMany({ where: {
      jobId: job.id, channelId: { in: channels.map(c => c.id) }, fullUpdate: false,
    }, data: { fullUpdate: true, status: "QUEUED", availableAt: new Date() } });
    if (day) await tx.updateSchedule.create({ data: { day, jobId: job.id } });
    return { jobId: job.id, joined };
  }, { timeout: 30000 });
}

export async function getUpdateProgress() {
  const job = await prisma.updateJob.findFirst({
    where: { status: { in: ["QUEUED", "RUNNING"] } },
    orderBy: { createdAt: "asc" }, include: { tasks: true },
  }) ?? await prisma.updateJob.findFirst({ orderBy: { createdAt: "desc" }, include: { tasks: true } });
  if (!job) return null;
  const counts = { total: job.tasks.length, completed: 0, failed: 0, pending: 0 };
  for (const task of job.tasks) {
    if (task.status === "COMPLETED") counts.completed++;
    else if (task.status === "FAILED") counts.failed++;
    else counts.pending++;
  }
  const next = job.tasks.filter(t => t.status === "QUEUED").sort((a,b) => a.availableAt.getTime() - b.availableAt.getTime())[0];
  const pulse = await prisma.apiCooldown.findUnique({ where: { key: "worker-heartbeat" } });
  return { id: job.id, status: job.status, ...counts,
    workerOnline: Boolean(pulse && pulse.until.getTime() > Date.now()),
    nextRetryAt: next && next.availableAt.getTime() > Date.now() ? next.availableAt.toISOString() : null,
  };
}
