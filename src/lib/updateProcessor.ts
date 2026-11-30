import type { UpdateTask } from "@prisma/client";
import prisma from "./prisma";
import { getChannelStats } from "./services/youtube";
import { getVidiqStats, getVidiqVideoMetrics, restoreVidiqCooldowns, VidiqRetryError, vidiqCooldowns } from "./services/vidiq";
import { fetchVideoPage } from "./services/youtubeVideos";
import { persistVidiqStats } from "./services/persistStats";
import { normalizeVideoMetrics } from "./videoFilters";
import { ENQUEUE_LOCK } from "./updateQueue";

function today(date: Date | null) {
  const day = (d: Date) => new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10);
  return date && day(date) === day(new Date());
}
export function retryDelay(error: unknown, attempts: number) {
  const requested = (error as { retryAfterMs?: number })?.retryAfterMs;
  return Math.max(1000, Number.isFinite(requested) ? requested! : Math.min(3600000, 30000 * 2 ** Math.min(attempts, 7)));
}

export async function processUpdateTask(task: UpdateTask) {
  await restoreVidiqCooldowns(await prisma.apiCooldown.findMany({ where: { key: { startsWith: "vidiq:" } } }));
  try {
    const channel = await prisma.channel.findUnique({ where: { id: task.channelId } });
    if (!channel) {
      await prisma.updateTask.update({ where: { id: task.id }, data: { status: "COMPLETED", error: "Channel deleted" } });
      return;
    }
    const checkpoint = { attempts: 0, error: null, updatedAt: new Date(), availableAt: new Date() };
    if (task.fullUpdate && !task.statsComplete) {
      if (today(channel.youtubeUpdatedAt) && today(channel.vidiqUpdatedAt)) {
        await prisma.updateTask.update({ where: { id: task.id }, data: { ...checkpoint, statsComplete: true, stage: task.stage === "STATS" ? "VIDEOS" : task.stage } });
        return;
      }
      const pace = await prisma.apiCooldown.findUnique({ where: { key: "stats-pace" } });
      if (pace && pace.until.getTime() > Date.now()) {
        await prisma.updateTask.update({ where: { id: task.id }, data: { availableAt: pace.until } });
        return;
      }
      const until = new Date(Date.now() + 60000);
      await prisma.apiCooldown.upsert({ where: { key: "stats-pace" }, create: { key: "stats-pace", until }, update: { until } });
      if (!today(channel.youtubeUpdatedAt)) {
        try {
          const stats = await getChannelStats(channel.channel_id);
          await prisma.channel.update({ where: { id: channel.id }, data: {
            ...stats, youtubeUpdatedAt: new Date(), lastUpdateAttemptAt: new Date(), updatedAt: channel.updatedAt,
          } });
        } catch (error) {
          await prisma.channel.update({ where: { id: channel.id }, data: { lastUpdateStatus: "YOUTUBE_FAILED", lastUpdateAttemptAt: new Date(), updatedAt: channel.updatedAt } });
          throw error;
        }
      }
      if (!today(channel.vidiqUpdatedAt)) {
        try {
          const stats = await getVidiqStats(channel.channel_id);
          await prisma.$transaction(async tx => {
            await persistVidiqStats(tx, channel.id, stats);
            await tx.channel.update({ where: { id: channel.id }, data: {
              views30Days: stats.views30Days, vidiqUpdatedAt: new Date(), lastUpdateAttemptAt: new Date(), lastUpdateStatus: "SUCCESS",
            } });
            await tx.updateTask.update({ where: { id: task.id }, data: { ...checkpoint, statsComplete: true, stage: task.stage === "STATS" ? "VIDEOS" : task.stage } });
          }, { timeout: 120000 });
        } catch (error) {
          await prisma.channel.update({ where: { id: channel.id }, data: { lastUpdateStatus: "VIDIQ_FAILED", lastUpdateAttemptAt: new Date(), updatedAt: channel.updatedAt } });
          throw error;
        }
      } else {
        await prisma.updateTask.update({ where: { id: task.id }, data: { ...checkpoint, statsComplete: true, stage: task.stage === "STATS" ? "VIDEOS" : task.stage } });
      }
    } else if (task.stage === "VIDEOS") {
      const page = await fetchVideoPage(channel.channel_id, task.pageToken, task.playlistId);
      await prisma.$transaction(async tx => {
        for (const video of page.videos) await tx.channelVideo.upsert({ where: { id: video.id }, create: { ...video, channelId: channel.id }, update: video });
        await tx.updateTask.update({ where: { id: task.id }, data: {
          ...checkpoint, stage: page.nextPageToken ? "VIDEOS" : "METRICS", pageToken: page.nextPageToken,
          playlistId: page.playlistId, processed: { increment: page.videos.length },
        } });
        await tx.channelVideoSync.upsert({ where: { channelId: channel.id }, create: {
          channelId: channel.id, status: "RUNNING", processed: page.videos.length, runId: task.jobId,
        }, update: { status: "RUNNING", processed: task.processed + page.videos.length, heartbeatAt: new Date(), error: null, runId: task.jobId } });
      }, { timeout: 30000 });
    } else {
      const videos = await prisma.channelVideo.findMany({ where: { channelId: channel.id, id: { gt: task.metricCursor }, durationSeconds: { gt: 180 } }, orderBy: { id: "asc" }, take: 30, select: { id: true } });
      if (!videos.length) {
        await prisma.$transaction([
          prisma.updateTask.updateMany({ where: { id: task.id, OR: [{ fullUpdate: false }, { statsComplete: true }] }, data: { ...checkpoint, status: "COMPLETED" } }),
          prisma.channelVideoSync.upsert({ where: { channelId: channel.id }, create: { channelId: channel.id, status: "COMPLETED", completedAt: new Date() }, update: { status: "COMPLETED", completedAt: new Date(), heartbeatAt: new Date(), error: null } }),
        ]);
      } else {
        const ids = videos.map(v => v.id);
        const scores = normalizeVideoMetrics(await getVidiqVideoMetrics(ids), ids);
        await prisma.$transaction(async tx => {
          for (const [id, breakoutScore] of scores) await tx.channelVideo.updateMany({ where: { id, channelId: channel.id }, data: { breakoutScore, metricsUpdatedAt: new Date() } });
          await tx.updateTask.update({ where: { id: task.id }, data: { ...checkpoint, metricCursor: ids[ids.length - 1] } });
        }, { timeout: 30000 });
      }
    }
  } catch (error) {
    const attempts = task.attempts + 1;
    // A VidIQ cooldown is an expected wait, not a failure: retry silently without an error text.
    const waiting = error instanceof VidiqRetryError;
    const message = waiting ? null : error instanceof Error ? error.message.slice(0, 500) : "Update failed";
    await prisma.updateTask.update({ where: { id: task.id }, data: {
      attempts, status: attempts >= 20 ? "FAILED" : "QUEUED", error: message,
      availableAt: new Date(Date.now() + retryDelay(error, attempts)), updatedAt: new Date(),
    } });
    await prisma.channelVideoSync.updateMany({ where: { channelId: task.channelId }, data: { status: attempts >= 20 ? "FAILED" : "RETRY", error: message, heartbeatAt: new Date() } });
    if (!waiting) console.warn("[Worker] Retry", task.channelId, task.stage, attempts, message);
  } finally {
    for (const row of vidiqCooldowns()) {
      await prisma.$executeRaw`INSERT INTO api_cooldowns (key, "until") VALUES (${row.key}, ${row.until})
        ON CONFLICT (key) DO UPDATE SET "until" = GREATEST(api_cooldowns."until", EXCLUDED."until")`;
    }
  }
}

export async function finishJobIfReady(jobId: string) {
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ENQUEUE_LOCK})`;
    const pending = await tx.updateTask.count({ where: { jobId, status: "QUEUED" } });
    if (pending) return;
    const failed = await tx.updateTask.count({ where: { jobId, status: "FAILED" } });
    await tx.updateJob.update({ where: { id: jobId }, data: { status: failed ? "PARTIAL" : "COMPLETED", completedAt: new Date() } });
  });
}
