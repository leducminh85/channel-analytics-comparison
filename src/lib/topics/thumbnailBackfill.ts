import prisma from "../prisma";
import { MIN_VIDEO_DURATION_SECONDS } from "../services/youtubeVideos";
import { refreshTagOverrides } from "./tagOverrides";
import { TOPIC_MODEL, OllamaUnavailableError, classifyVideo, isGenericTitle, videoCategory, type VideoTopics } from "./classifier";
import { channelCategory, type ChannelCategory } from "./channelCategory";
import { fetchCaption } from "./captions";

// Tagging run: every long video of every channel gets the five tag dimensions (category, topic, character,
// behavior, story angle) from title + thumbnail + stored transcript, one video per AI call. It runs inside
// the night-time window (Vietnam time) or after an admin presses Start, until Stop.
// Crime-channel titles that name neither a person nor an act ("Camera Captures What No One Was Supposed To See")
// get their caption downloaded first, falling back to the thumbnail alone when YouTube gives none.

export const BACKFILL_ID = "default";
const MAX_ATTEMPTS = 3;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export type BackfillVideo = { id: string; title: string; channel?: string; channelId: string; caption: string | null };
const LOG_KEEP = 3000;

async function log(level: "INFO" | "ERROR", message: string, video?: BackfillVideo, tags?: string) {
  await prisma.topicBackfillLog.create({ data: {
    level, message: message.slice(0, 500), channel: video?.channel ?? null, videoId: video?.id ?? null, title: video?.title ?? null, tags: tags ?? null,
  } }).catch(() => {});
}

export function vietnamHour(now = new Date()) {
  return (now.getUTCHours() + 7) % 24;
}

/** Hours are [start, end); a window like 22 → 5 wraps past midnight, start === end means all day. */
export function inBackfillWindow(hour: number, start: number, end: number) {
  if (start === end) return true;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

export async function getBackfillSettings() {
  return prisma.topicBackfill.upsert({ where: { id: BACKFILL_ID }, create: { id: BACKFILL_ID }, update: {} });
}

/** forceUntil value for a run started by hand: it lasts until Stop. */
export const RUN_UNTIL_STOPPED = new Date("2100-01-01T00:00:00Z");

export function backfillActive(settings: { enabled: boolean; startHour: number; endHour: number; forceUntil: Date | null }, now = new Date()) {
  if (settings.forceUntil && settings.forceUntil > now) return true;
  return settings.enabled && inBackfillWindow(vietnamHour(now), settings.startHour, settings.endHour);
}

/** Untagged long videos of every channel, most viewed first: rank 1 of every channel, then rank 2… */
export async function nextBackfillVideos(take: number, exclude: string[] = []): Promise<BackfillVideo[]> {
  return prisma.$queryRaw<BackfillVideo[]>`
    SELECT r.id, r.title, trim(c.title) AS channel, r."channelId", r.caption FROM (
      SELECT v.id, v.title, v."channelId", v."topicStatus", v."topicAttempts", v."topicAnalyzedAt",
        CASE WHEN v."captionStatus" = 'OK' THEN left(v.caption, 2000) END AS caption,
        row_number() OVER (PARTITION BY v."channelId" ORDER BY v."viewCount" DESC, v.id) AS rk
      FROM "channel_videos" v WHERE v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS}
    ) r JOIN "channels" c ON c.id = r."channelId"
    WHERE r."topicAnalyzedAt" IS NULL
      AND (r."topicStatus" = 'PENDING' OR (r."topicStatus" = 'ERROR' AND r."topicAttempts" < ${MAX_ATTEMPTS}))
      AND NOT (r.id = ANY(${exclude}))
    ORDER BY r.rk, r."channelId"
    LIMIT ${take}`;
}

/** All long videos: how many are tagged and how many failed for good. */
export async function backfillProgress() {
  const [row] = await prisma.$queryRaw<{ target: bigint; done: bigint; failed: bigint }[]>`
    SELECT count(*) AS target,
      count(*) FILTER (WHERE v."topicAnalyzedAt" IS NOT NULL) AS done,
      count(*) FILTER (WHERE v."topicAnalyzedAt" IS NULL AND v."topicStatus" = 'ERROR' AND v."topicAttempts" >= ${MAX_ATTEMPTS}) AS failed
    FROM "channel_videos" v WHERE v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS}`;
  return { target: Number(row.target), done: Number(row.done), failed: Number(row.failed) };
}

/** The video's thumbnail (480×360), or null when it cannot be downloaded (the title still counts). */
export async function loadThumbnail(videoId: string): Promise<Buffer | null> {
  try {
    const response = await fetch(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  } catch {
    return null;
  }
}

// Shared with the caption tagging loop: once YouTube blocks caption downloads, both stop for a while.
const CAPTION_COOLDOWN_KEY = "youtube-captions";
const CAPTION_COOLDOWN_MS = 30 * 60000;
const CAPTION_DELAY_MS = [5000, 10000];

/** The caption to tag from (stored, or downloaded now); null when there is none to use. */
async function captionText(video: BackfillVideo): Promise<string | null> {
  const row = await prisma.channelVideo.findUnique({ where: { id: video.id }, select: { caption: true, captionStatus: true } });
  if (row?.captionStatus === "OK" && row.caption) return row.caption;
  if (row && row.captionStatus !== "PENDING") return null;
  if (await captionsBlocked()) return null;
  await pause(CAPTION_DELAY_MS[0] + Math.random() * (CAPTION_DELAY_MS[1] - CAPTION_DELAY_MS[0]));
  const caption = await fetchCaption(video.id).catch(error => ({ status: "UNAVAILABLE" as const, reason: (error as Error).message }));
  if (caption.status === "BLOCKED") {
    const until = new Date(Date.now() + CAPTION_COOLDOWN_MS);
    await prisma.apiCooldown.upsert({ where: { key: CAPTION_COOLDOWN_KEY }, create: { key: CAPTION_COOLDOWN_KEY, until }, update: { until } });
    await log("ERROR", "YouTube tạm chặn tải caption, 30 phút tới dùng thumbnail cho cả tiêu đề chung chung.", video);
    return null;
  }
  const ok = caption.status === "OK";
  await prisma.channelVideo.update({ where: { id: video.id }, data: {
    hasCaption: ok, captionCheckedAt: new Date(), captionStatus: caption.status,
    caption: ok ? caption.text : null, captionLanguage: ok ? caption.language : null, captionError: ok ? null : caption.reason,
  } });
  return ok ? caption.text : null;
}

async function captionsBlocked() {
  const cooldown = await prisma.apiCooldown.findUnique({ where: { key: CAPTION_COOLDOWN_KEY } });
  return Boolean(cooldown && cooldown.until > new Date());
}

async function saveTags(video: BackfillVideo, result: VideoTopics | undefined, source: "CAPTION" | "THUMBNAIL") {
  if (!result) {
    const reason = "AI không trả kết quả cho video này.";
    await prisma.channelVideo.update({ where: { id: video.id }, data: { topicStatus: "ERROR", topicAttempts: { increment: 1 }, topicError: reason } });
    await log("ERROR", reason, video);
    return false;
  }
  const rows = Object.entries(result.tags).flatMap(([category, list]) => list.map(tag => ({ videoId: video.id, category, tag })));
  await prisma.$transaction([
    prisma.videoTopicTag.deleteMany({ where: { videoId: video.id } }),
    prisma.videoTopicTag.createMany({ data: rows, skipDuplicates: true }),
    prisma.channelVideo.update({ where: { id: video.id }, data: {
      topicStatus: "DONE", topicSource: source, topicModel: TOPIC_MODEL, topicError: null, topicAnalyzedAt: new Date(),
    } }),
  ]);
  const how = source === "CAPTION" ? " (có phụ đề)" : "";
  const detail = result.detail ? ` · ${result.detail}` : "";
  await log("INFO", `Đã gắn tag${how}${detail}`, video, rows.map(row => row.tag).join(", "));
  return true;
}

// A video ready for the AI: its thumbnail already downloaded, or its caption.
type Job = { video: BackfillVideo; image: Buffer | null; caption: string | null; channel: ChannelCategory };

// Two AI calls are always in flight so the GPU never waits between videos: while one is answered,
// the next is already queued in Ollama. Picking videos, downloading thumbnails and (paced) caption
// downloads happen in the background, never between two AI calls.
const AI_WORKERS = Math.min(4, Math.max(1, Number(process.env.TOPIC_BACKFILL_WORKERS) || 2));
const READY_TARGET = 8;
const MAX_CAPTION_QUEUE = 20;

class BackfillPipeline {
  private ready: Job[] = [];
  private captionQueue: { video: BackfillVideo; channel: ChannelCategory }[] = [];
  private channels = new Map<string, ChannelCategory>();
  // A background top-up that failed (database, or Ollama while deciding a channel's category); thrown to a worker.
  private failure: Error | null = null;
  private claimed = new Set<string>();
  private filling: Promise<void> | null = null;
  private captionLane: Promise<void> | null = null;
  private generation = 0;
  exhausted = false;

  get idle() {
    return !this.ready.length && !this.captionQueue.length && !this.claimed.size && !this.filling && !this.captionLane;
  }

  /** Drops everything prepared (the run was paused); nothing was written for those videos. */
  reset() {
    this.generation++;
    this.ready = [];
    this.captionQueue = [];
    this.claimed.clear();
    this.channels.clear();
    this.exhausted = false;
  }

  /** Tops up the ready queue in the background; resolves when this top-up is done. */
  fill() {
    if (this.ready.length >= READY_TARGET || this.filling) return this.filling ?? Promise.resolve();
    const generation = this.generation;
    this.filling = (async () => {
      const videos = await nextBackfillVideos(READY_TARGET, [...this.claimed]);
      if (generation !== this.generation) return;
      this.exhausted = !videos.length;
      for (const video of videos) this.claimed.add(video.id);
      // Each channel's Main Category is decided once (one AI call over its top titles), then stored.
      for (const channelId of new Set(videos.map(video => video.channelId))) {
        if (!this.channels.has(channelId)) this.channels.set(channelId, await channelCategory(channelId));
      }
      if (generation !== this.generation) return;
      const needsCaption = (video: BackfillVideo) => !video.caption && videoCategory(this.channels.get(video.channelId)!, video.title).family === "CRIME" && isGenericTitle(video.title);
      const blocked = videos.some(needsCaption) && await captionsBlocked();
      const now: BackfillVideo[] = [];
      for (const video of videos) {
        const channel = this.channels.get(video.channelId)!;
        if (!blocked && needsCaption(video) && this.captionQueue.length < MAX_CAPTION_QUEUE) this.captionQueue.push({ video, channel });
        else now.push(video);
      }
      const images = await Promise.all(now.map(video => loadThumbnail(video.id)));
      if (generation !== this.generation) return;
      now.forEach((video, index) => this.ready.push({ video, image: images[index], caption: video.caption, channel: this.channels.get(video.channelId)! }));
      this.runCaptionLane();
    })().catch(error => {
      // Videos claimed by the failed top-up are released so a later top-up picks them again.
      this.reset();
      this.failure = error as Error;
    }).finally(() => { this.filling = null; });
    return this.filling;
  }

  /** Caption downloads one at a time with the usual pause between them, beside the AI calls. */
  private runCaptionLane() {
    if (this.captionLane || !this.captionQueue.length) return;
    const generation = this.generation;
    this.captionLane = (async () => {
      while (this.captionQueue.length && generation === this.generation) {
        const { video, channel } = this.captionQueue.shift()!;
        const caption = await captionText(video).catch(() => null);
        const image = await loadThumbnail(video.id);
        if (generation !== this.generation) return;
        this.ready.push({ video, image, caption, channel });
      }
    })().finally(() => { this.captionLane = null; });
  }

  /** The next video for the AI. */
  take(): Job | undefined {
    return this.ready.shift();
  }

  done(job: Job) {
    this.claimed.delete(job.video.id);
  }

  /** Waits until a job is ready, the list ran out, or a short while passed. */
  async waitForWork() {
    const started = Date.now();
    while (!this.ready.length && Date.now() - started < 2000) {
      await this.fill();
      if (this.failure) {
        const failure = this.failure;
        this.failure = null;
        throw failure;
      }
      if (this.ready.length || (this.exhausted && !this.captionLane && !this.captionQueue.length)) return;
      await pause(100);
    }
  }

  hasWork() {
    return this.ready.length > 0;
  }
}

async function runJob(job: Job) {
  const { video } = job;
  const { category, family } = videoCategory(job.channel, video.title);
  const result = await classifyVideo({
    title: video.title, channel: video.channel ?? "", category, family, caption: job.caption, image: job.image,
  }).catch(error => {
    if (error instanceof OllamaUnavailableError) throw error;
    return undefined;
  });
  return Number(await saveTags(video, result, job.caption ? "CAPTION" : "THUMBNAIL"));
}

export async function runBackfillLoop(shouldStop: () => boolean) {
  if (process.env.TOPIC_ANALYSIS_ENABLED === "false") return;
  console.info(`[Topics] Thumbnail backfill loop started (${AI_WORKERS} AI calls in flight)`);
  const pipeline = new BackfillPipeline();
  // Logged state changes only, so the log reads "started / stopped / finished" instead of one line per poll.
  let state: "idle" | "running" | "finished" = "idle";
  let settings = await getBackfillSettings().catch(() => null);
  let checkedAt = 0;
  let batches = 0;
  let ollamaDownUntil = 0;

  // Settings are re-read every few seconds, not before every AI call.
  async function current() {
    if (!settings || Date.now() - checkedAt > 5000) {
      settings = await getBackfillSettings();
      checkedAt = Date.now();
      await refreshTagOverrides();
    }
    return settings;
  }

  async function worker() {
    while (!shouldStop()) {
      try {
        const config = await current();
        if (!backfillActive(config) || Date.now() < ollamaDownUntil) {
          if (state === "running" && !backfillActive(config)) {
            state = "idle";
            pipeline.reset();
            await log("INFO", "Tạm dừng: ngoài khung giờ chạy hoặc đã tắt.");
          }
          await pause(backfillActive(config) ? 5000 : 15000);
          continue;
        }
        void pipeline.fill();
        if (!pipeline.hasWork()) await pipeline.waitForWork();
        const job = pipeline.take();
        if (!job) {
          if (pipeline.exhausted && pipeline.idle) {
            if (state !== "finished") await log("INFO", "Đã gắn tag xong toàn bộ video của mọi kênh.");
            state = "finished";
            await pause(60000);
            pipeline.exhausted = false;
          }
          continue;
        }
        if (state !== "running") {
          state = "running";
          await log("INFO", `Bắt đầu chạy: ${AI_WORKERS} lượt gọi AI song song.`);
        }
        try {
          const tagged = await runJob(job);
          await prisma.topicBackfill.update({ where: { id: BACKFILL_ID }, data: { lastBatchAt: new Date(), lastError: null, processed: { increment: tagged } } });
        } finally {
          pipeline.done(job);
        }
        if (++batches % 200 === 0) {
          await prisma.$executeRaw`DELETE FROM "topic_backfill_logs" WHERE id <= (SELECT max(id) FROM "topic_backfill_logs") - ${LOG_KEEP}`;
        }
      } catch (error) {
        const message = (error as Error).message.slice(0, 300);
        console.warn("[Topics] Backfill batch failed:", message);
        const ollamaDown = error instanceof OllamaUnavailableError;
        // One line and one 2-minute wait for all workers when Ollama is down.
        if (!ollamaDown || Date.now() >= ollamaDownUntil) {
          if (ollamaDown) ollamaDownUntil = Date.now() + 120000;
          await log("ERROR", ollamaDown ? `${message} Thử lại sau 2 phút.` : message);
          await prisma.topicBackfill.updateMany({ where: { id: BACKFILL_ID }, data: { lastError: message, lastBatchAt: new Date() } }).catch(() => {});
        }
        await pause(ollamaDown ? 5000 : 15000);
      }
    }
  }

  await Promise.all(Array.from({ length: AI_WORKERS }, worker));
}
