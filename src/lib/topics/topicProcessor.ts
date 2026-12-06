import type { ChannelVideo, TopicTask } from "@prisma/client";
import prisma from "../prisma";
import { MIN_VIDEO_DURATION_SECONDS } from "../services/youtubeVideos";
import { fetchCaption } from "./captions";
import { classifyVideo, OllamaUnavailableError, TOPIC_MODEL, videoCategory } from "./classifier";
import { channelCategory } from "./channelCategory";
import { loadThumbnail } from "./thumbnailBackfill";
import { refreshTagOverrides } from "./tagOverrides";

const BATCH_SIZE = 10;
const MAX_ATTEMPTS = 3;
// Same shape as deep-searching's running analysis worker: one video at a time, plus a random
// pause of a few seconds before each caption download (its captions end up ≥ 8 s apart).
const CONCURRENCY = Math.min(4, Math.max(1, Number(process.env.TOPIC_CONCURRENCY) || 1));
const MIN_DELAY_MS = Math.max(0, Number(process.env.TOPIC_MIN_DELAY_SECONDS ?? 5)) * 1000;
const MAX_DELAY_MS = Math.max(MIN_DELAY_MS, Number(process.env.TOPIC_MAX_DELAY_SECONDS ?? 10) * 1000);
const CAPTION_COOLDOWN_KEY = "youtube-captions";
const CAPTION_COOLDOWN_MS = 30 * 60000;
const MAX_CAPTION_COOLDOWN_MS = 6 * 3600000;
const FOLLOW_UP_INTERVAL_MS = 10 * 60000;

export const TOPIC_ACTIVE_STATUSES = ["QUEUED", "RUNNING"];

class CaptionBlockedError extends Error {}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

let consecutiveBlocks = 0;
async function pacedFetchCaption(videoId: string) {
  await pause(MIN_DELAY_MS + Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS));
  return fetchCaption(videoId);
}

type VideoRow = Pick<ChannelVideo, "id" | "channelId" | "title" | "description" | "caption" | "captionLanguage" | "captionStatus">;

export function pendingTopicWhere(channelId?: string | { in: string[] }) {
  return {
    ...(channelId ? { channelId } : {}),
    durationSeconds: { gt: MIN_VIDEO_DURATION_SECONDS },
    OR: [{ topicStatus: "PENDING" }, { topicStatus: "ERROR", topicAttempts: { lt: MAX_ATTEMPTS } }],
  };
}

async function analyzeVideo(video: VideoRow) {
  // Re-analysis (e.g. after a prompt change) reuses the stored caption instead of downloading it again.
  const caption = video.captionStatus === "OK" && video.caption
    ? { status: "OK" as const, text: video.caption, language: video.captionLanguage ?? "", kind: "manual" as const }
    : await pacedFetchCaption(video.id);
  if (caption.status === "BLOCKED") throw new CaptionBlockedError(caption.reason);
  consecutiveBlocks = 0;
  const hasCaption = caption.status === "OK";
  // Without captions, the title and thumbnail still carry most of the story for these channels.
  const source = hasCaption ? "CAPTION" : "TITLE";
  const channel = await channelCategory(video.channelId);
  const { tags } = await classifyVideo({
    title: video.title, channel: channel.title, ...videoCategory(channel, video.title),
    caption: hasCaption ? caption.text : null, image: await loadThumbnail(video.id),
  });
  const rows = Object.entries(tags).flatMap(([category, list]) => list.map(tag => ({ videoId: video.id, category, tag })));
  await prisma.$transaction([
    prisma.videoTopicTag.deleteMany({ where: { videoId: video.id } }),
    prisma.videoTopicTag.createMany({ data: rows, skipDuplicates: true }),
    prisma.channelVideo.update({ where: { id: video.id }, data: {
      topicStatus: hasCaption ? "DONE" : "NO_CAPTION", topicSource: source, topicModel: TOPIC_MODEL,
      topicError: hasCaption ? null : caption.reason, topicAnalyzedAt: new Date(),
      hasCaption, captionCheckedAt: new Date(),
      captionStatus: hasCaption ? "OK" : caption.status,
      caption: hasCaption ? caption.text : null,
      captionLanguage: hasCaption ? caption.language : null,
      captionError: hasCaption ? null : caption.reason,
    } }),
  ]);
}

async function processBatch(task: TopicTask) {
  await prisma.topicTask.update({ where: { channelId: task.channelId }, data: { status: "RUNNING", heartbeatAt: new Date(), error: null } });
  const videos = await prisma.channelVideo.findMany({
    where: pendingTopicWhere(task.channelId),
    orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { id: "desc" }],
    take: BATCH_SIZE,
    select: { id: true, channelId: true, title: true, description: true, caption: true, captionLanguage: true, captionStatus: true },
  });
  if (!videos.length) {
    await prisma.topicTask.updateMany({ where: { channelId: task.channelId, status: "RUNNING" }, data: { status: "DONE", completedAt: new Date(), heartbeatAt: new Date() } });
    return;
  }

  let fatal: Error | null = null;
  const queue = [...videos];
  const runOne = async () => {
    while (!fatal && queue.length) {
      const video = queue.shift()!;
      try {
        await analyzeVideo(video);
      } catch (error) {
        if (error instanceof CaptionBlockedError || error instanceof OllamaUnavailableError) { fatal = error; queue.unshift(video); return; }
        await prisma.channelVideo.update({ where: { id: video.id }, data: {
          topicStatus: "ERROR", topicAttempts: { increment: 1 }, topicError: (error as Error).message.slice(0, 500),
        } });
      }
      const current = await prisma.topicTask.update({ where: { channelId: task.channelId }, data: { processed: { increment: 1 }, heartbeatAt: new Date() } });
      if (current.status === "PAUSED") return;
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, runOne));

  if (fatal) {
    const blocked = (fatal as Error) instanceof CaptionBlockedError;
    // Repeated blocks back off 30 min → 1 h → 2 h … (max 6 h); any successful caption resets it.
    if (blocked) consecutiveBlocks++;
    const until = new Date(Date.now() + (blocked ? Math.min(MAX_CAPTION_COOLDOWN_MS, CAPTION_COOLDOWN_MS * 2 ** (consecutiveBlocks - 1)) : 2 * 60000));
    if (blocked) await prisma.apiCooldown.upsert({ where: { key: CAPTION_COOLDOWN_KEY }, create: { key: CAPTION_COOLDOWN_KEY, until }, update: { until } });
    await prisma.topicTask.updateMany({ where: { channelId: task.channelId, status: "RUNNING" }, data: {
      status: "QUEUED", availableAt: until, error: `${(fatal as Error).message} Tự thử lại lúc ${until.toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.`,
    } });
  }
}

// Channels that finished once keep getting their newly synced videos tagged.
async function requeueFinishedChannels() {
  await prisma.$executeRaw`
    UPDATE "topic_tasks" t SET "status" = 'QUEUED', "availableAt" = NOW(), "error" = NULL
    WHERE t."status" = 'DONE' AND EXISTS (
      SELECT 1 FROM "channel_videos" v
      WHERE v."channelId" = t."channelId" AND v."topicStatus" = 'PENDING' AND v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS}
    )`;
}

export async function runTopicLoop(shouldStop: () => boolean) {
  if (process.env.TOPIC_ANALYSIS_ENABLED === "false") return;
  console.info(`[Topics] Tagging loop started (model ${TOPIC_MODEL}, concurrency ${CONCURRENCY})`);
  let lastFollowUp = 0;
  while (!shouldStop()) {
    try {
      const cooldown = await prisma.apiCooldown.findUnique({ where: { key: CAPTION_COOLDOWN_KEY } });
      if (cooldown && cooldown.until.getTime() > Date.now()) { await pause(15000); continue; }
      if (Date.now() - lastFollowUp > FOLLOW_UP_INTERVAL_MS) { lastFollowUp = Date.now(); await requeueFinishedChannels(); }
      const task = await prisma.topicTask.findFirst({
        where: { status: { in: TOPIC_ACTIVE_STATUSES }, availableAt: { lte: new Date() } },
        orderBy: [{ requestedAt: "asc" }, { channelId: "asc" }],
      });
      if (!task) { await pause(5000); continue; }
      await refreshTagOverrides();
      await processBatch(task);
    } catch (error) {
      console.error("[Topics] Loop error", error);
      await pause(15000);
    }
  }
}
