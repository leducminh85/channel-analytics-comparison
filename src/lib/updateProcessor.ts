import type { Channel, Prisma, UpdateTask } from "@prisma/client";
import prisma from "./prisma";
import { getChannelStats } from "./services/youtube";
import { getVidiqStats, restoreVidiqCooldowns, VidiqRetryError, vidiqCooldowns } from "./services/vidiq";
import { VIDIQ_GAP_KEY } from "./services/vidiqRateLimit";
import { fetchVideoPage } from "./services/youtubeVideos";
import { persistVidiqStats } from "./services/persistStats";
import { refreshChannelBreakoutScores } from "./breakoutScore";
import { ENQUEUE_LOCK } from "./updateQueue";
import { videoText } from "./groupTags/vectors";

function today(date: Date | null) {
  const day = (d: Date) => new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10);
  return date && day(date) === day(new Date());
}
export function retryDelay(error: unknown, attempts: number) {
  const requested = (error as { retryAfterMs?: number })?.retryAfterMs;
  return Math.max(1000, Number.isFinite(requested) ? requested! : Math.min(3600000, 30000 * 2 ** Math.min(attempts, 7)));
}

/**
 * The next step to run: work someone is waiting for first, then the oldest job. One channel's stats are fetched
 * per VidIQ gap (vidiqRateLimit.ts); until the gap is over, video lists are fetched instead.
 */
export async function nextUpdateTask() {
  const gap = await prisma.apiCooldown.findUnique({ where: { key: VIDIQ_GAP_KEY } });
  const gapOpen = !gap || gap.until.getTime() <= Date.now();
  return prisma.updateTask.findFirst({
    where: {
      status: "QUEUED", availableAt: { lte: new Date() }, job: { status: { in: ["QUEUED", "RUNNING"] } },
      // The steps that do not fetch stats (see wantsStats).
      ...(gapOpen ? {} : { OR: [{ fullUpdate: false }, { statsComplete: true }, { priority: { gt: 0 }, stage: { notIn: STATS_STAGES } }] }),
    },
    orderBy: [{ priority: "desc" }, { job: { createdAt: "asc" } }, { updatedAt: "asc" }, { id: "asc" }],
  });
}

const STATS_STAGES = ["STATS", "LAST_STATS"];
// Priority tasks fetch their videos first and the stats last (stage LAST_STATS).
const wantsStats = (task: UpdateTask) => task.fullUpdate && !task.statsComplete && (task.priority === 0 || STATS_STAGES.includes(task.stage));

/** YouTube and VidIQ numbers of one channel, fetched at the same time; whichever succeeds is saved. */
async function updateStats(channel: Channel) {
  const save = (data: Prisma.ChannelUpdateInput) => prisma.channel.update({ where: { id: channel.id }, data: { ...data, lastUpdateAttemptAt: new Date() } });
  const [youtube, vidiq] = await Promise.allSettled([
    today(channel.youtubeUpdatedAt) ? null : getChannelStats(channel.channel_id),
    today(channel.vidiqUpdatedAt) ? null : getVidiqStats(channel.channel_id),
  ]);
  if (youtube.status === "fulfilled" && youtube.value) await save({ ...youtube.value, youtubeUpdatedAt: new Date(), updatedAt: channel.updatedAt });
  if (vidiq.status === "fulfilled" && vidiq.value) {
    const stats = vidiq.value;
    await prisma.$transaction(async tx => {
      await persistVidiqStats(tx, channel.id, stats);
      await tx.channel.update({ where: { id: channel.id }, data: {
        views30Days: stats.views30Days, vidiqUpdatedAt: new Date(), lastUpdateAttemptAt: new Date(), lastUpdateStatus: "SUCCESS",
      } });
    }, { timeout: 120000 });
  }
  if (youtube.status === "rejected") {
    await save({ lastUpdateStatus: "YOUTUBE_FAILED", updatedAt: channel.updatedAt });
    throw youtube.reason;
  }
  if (vidiq.status === "rejected") {
    await save({ lastUpdateStatus: "VIDIQ_FAILED", updatedAt: channel.updatedAt });
    throw vidiq.reason;
  }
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
    const statsDone = task.stage === "STATS" ? { stage: "VIDEOS" } : task.stage === "LAST_STATS" ? { status: "COMPLETED" } : {};
    if (task.stage === "LAST_STATS" && task.statsComplete) {
      await prisma.updateTask.update({ where: { id: task.id }, data: { ...checkpoint, status: "COMPLETED" } });
    } else if (wantsStats(task)) {
      await updateStats(channel);
      await prisma.updateTask.update({ where: { id: task.id }, data: { ...checkpoint, statsComplete: true, ...statsDone } });
    } else if (task.stage === "VIDEOS") {
      const page = await fetchVideoPage(channel.channel_id, task.pageToken, task.playlistId);
      await prisma.$transaction(async tx => {
        // A video whose title or description changed is embedded again, and sorted into topics again with it.
        const saved = await tx.channelVideo.findMany({ where: { id: { in: page.videos.map(video => video.id) } }, select: { id: true, title: true, description: true } });
        const before = new Map(saved.map(video => [video.id, videoText(video.title, video.description)]));
        const changed = page.videos.filter(video => before.has(video.id) && before.get(video.id) !== videoText(video.title, video.description)).map(video => video.id);
        if (changed.length) await tx.videoEmbedding.deleteMany({ where: { videoId: { in: changed } } });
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
      // Breakout scores are computed locally from stored view counts; no VidIQ account needed.
      await refreshChannelBreakoutScores(prisma, channel.id);
      await prisma.$transaction([
        prisma.updateTask.updateMany({ where: { id: task.id, OR: [{ fullUpdate: false }, { statsComplete: true }] }, data: { ...checkpoint, status: "COMPLETED" } }),
        prisma.updateTask.updateMany({ where: { id: task.id, fullUpdate: true, statsComplete: false }, data: { ...checkpoint, stage: "LAST_STATS" } }),
        prisma.channelVideoSync.upsert({ where: { channelId: channel.id }, create: { channelId: channel.id, status: "COMPLETED", completedAt: new Date() }, update: { status: "COMPLETED", completedAt: new Date(), heartbeatAt: new Date(), error: null } }),
      ]);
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
