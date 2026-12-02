import sharp from "sharp";
import prisma from "../prisma";
import { MIN_VIDEO_DURATION_SECONDS } from "../services/youtubeVideos";
import { TOPIC_CATEGORIES, activeTopicTags, topicTagLabel, type TopicCategory } from "./taxonomy";
import { refreshTagOverrides } from "./tagOverrides";
import {
  OLLAMA_URL, TOPIC_MODEL, OllamaUnavailableError, classifyTopics, dropUnsupportedTags, isGenericTitle, normalizeTopicTags, tagList, withTitleTags,
  type TopicTags,
} from "./classifier";
import { fetchCaption } from "./captions";

// Initial tagging data: each channel's most popular videos are tagged from their thumbnail and
// title, several thumbnails per AI call, only inside a night-time window (Vietnam time).
// Titles that name neither an offender nor an act ("Camera Captures What No One Was Supposed To See")
// are tagged from the caption instead, falling back to the thumbnail when YouTube gives none.

export const BACKFILL_ID = "default";
export const BACKFILL_GRID_SIZES = [1, 2, 4] as const;
const MAX_ATTEMPTS = 3;
const TILE_W = 320;
const TILE_H = 180;
const FIELDS: Record<TopicCategory, string> = { LOCATION: "locations", SUBJECT: "subjects", CONFLICT: "conflicts" };
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export type BackfillVideo = { id: string; title: string; channel?: string };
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

export function backfillActive(settings: { enabled: boolean; startHour: number; endHour: number; forceUntil: Date | null }, now = new Date()) {
  if (settings.forceUntil && settings.forceUntil > now) return true;
  return settings.enabled && inBackfillWindow(vietnamHour(now), settings.startHour, settings.endHour);
}

/** The top `perChannel` long videos of every channel by views; rank 1 of every channel first. */
function rankedVideosSql(perChannel: number) {
  return prisma.$queryRaw<BackfillVideo[]>`
    SELECT r.id, r.title, c.title AS channel FROM (
      SELECT v.id, v.title, v."channelId", v."topicStatus", v."topicAttempts", v."topicAnalyzedAt",
        row_number() OVER (PARTITION BY v."channelId" ORDER BY v."viewCount" DESC, v.id) AS rk
      FROM "channel_videos" v WHERE v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS}
    ) r JOIN "channels" c ON c.id = r."channelId"
    WHERE r.rk <= ${perChannel} AND r."topicAnalyzedAt" IS NULL
      AND (r."topicStatus" = 'PENDING' OR (r."topicStatus" = 'ERROR' AND r."topicAttempts" < ${MAX_ATTEMPTS}))
    ORDER BY r.rk, r."channelId"
    LIMIT 4`;
}

export async function nextBackfillVideos(perChannel: number, take: number): Promise<BackfillVideo[]> {
  return (await rankedVideosSql(perChannel)).slice(0, take);
}

export async function backfillProgress(perChannel: number) {
  const [row] = await prisma.$queryRaw<{ target: bigint; done: bigint; failed: bigint; channels: bigint }[]>`
    SELECT count(*) AS target,
      count(*) FILTER (WHERE r."topicAnalyzedAt" IS NOT NULL) AS done,
      count(*) FILTER (WHERE r."topicAnalyzedAt" IS NULL AND r."topicStatus" = 'ERROR' AND r."topicAttempts" >= ${MAX_ATTEMPTS}) AS failed,
      count(DISTINCT r."channelId") AS channels
    FROM (
      SELECT v."channelId", v."topicStatus", v."topicAttempts", v."topicAnalyzedAt",
        row_number() OVER (PARTITION BY v."channelId" ORDER BY v."viewCount" DESC, v.id) AS rk
      FROM "channel_videos" v WHERE v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS}
    ) r WHERE r.rk <= ${perChannel}`;
  return { target: Number(row.target), done: Number(row.done), failed: Number(row.failed), channels: Number(row.channels) };
}

async function thumbnailTile(videoId: string, number: number) {
  const label = Buffer.from(`<svg width="${TILE_W}" height="${TILE_H}"><rect width="44" height="34" fill="#000"/><text x="8" y="26" font-size="26" font-family="Arial" font-weight="bold" fill="#ff0">${number}</text></svg>`);
  let image: Buffer;
  try {
    const response = await fetch(`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    image = await sharp(Buffer.from(await response.arrayBuffer())).resize(TILE_W, TILE_H).toBuffer();
  } catch {
    // A missing thumbnail still gets a numbered tile so the title alone can be tagged.
    image = await sharp({ create: { width: TILE_W, height: TILE_H, channels: 3, background: "#444" } }).png().toBuffer();
  }
  return sharp(image).composite([{ input: label, top: 0, left: 0 }]).png().toBuffer();
}

/** Numbered thumbnails side by side (2 → 2×1, 4 → 2×2), one image for one AI call. */
export async function buildThumbnailGrid(videos: BackfillVideo[]) {
  const cols = Math.min(3, Math.ceil(Math.sqrt(videos.length)));
  const rows = Math.ceil(videos.length / cols);
  const tiles = await Promise.all(videos.map(async (video, index) => ({
    input: await thumbnailTile(video.id, index + 1), left: (index % cols) * TILE_W, top: Math.floor(index / cols) * TILE_H,
  })));
  return sharp({ create: { width: cols * TILE_W, height: rows * TILE_H, channels: 3, background: "#000" } })
    .composite(tiles).jpeg({ quality: 85 }).toBuffer();
}

export function buildThumbnailPrompt(videos: BackfillVideo[]) {
  const where = videos.length === 1
    ? "The image is the video's thumbnail (numbered 1)."
    : "The image is a grid of numbered thumbnails (the number is in the yellow box at the top-left of each).";
  return `You label YouTube videos for a content-research database (neutral archival indexing of already-published videos). ${where}
For EACH numbered video, the TITLE states the main theme; use its thumbnail (place, uniforms, logos, signs, receipts,
the caption text written on it) to confirm where it happens, who the offender is and what they do.
Pick tags ONLY from the allowed lists; usually 1-2 per category. Tag only what the title or thumbnail clearly shows.
subjects = WHO the offender is (the person causing the trouble), usually a noun in the title ("Dumb Customers" -> customer,
"Passengers" -> passenger, "Target Employee" -> employee, "Karens" / "Entitled Woman" -> karen_entitled, "Teen" -> teen_minor,
"Wives" -> wife, "Girlfriends" -> girlfriend, "Shoplifters" / "Thief" -> thief, "Scammer" -> scammer, "Killer" -> killer,
"Drug Dealers" / "Trafficker" -> drug_dealer, "Daughter Attacks Mom" -> child, "Son-in-Law" -> relative).
Never the victim or the police: in "Cops Save Boyfriends From Psycho Girlfriends" the offender is girlfriend; in
"Husband Beater" the husband is the victim. customer ONLY for someone buying from or staying at a business (shop,
restaurant, salon, hotel, bar); a shoplifter is thief, and a driver, drug dealer, suspect or passer-by is NOT a customer.
If no listed subject fits, use an empty list.
conflicts: when the title names the act (kill, steal, scam, punch, chase, drugs, crash), always tag it.
Not paying for food, a service, a taxi/rideshare fare or a bill -> dine_and_dash (not theft_shoplifting).
Return one entry per video with its number n and "story": one sentence describing what its thumbnail shows.

locations (max 3) — where the main events happen:
${tagList("LOCATION")}

subjects (max 2) — who the offender is:
${tagList("SUBJECT")}

conflicts (max 3) — the main conflict / action:
${tagList("CONFLICT")}

Videos:
${videos.map((video, index) => `${index + 1}. ${video.title}`).join("\n")}`;
}

function batchSchema(count: number) {
  const entry = {
    type: "object",
    properties: {
      n: { type: "integer" },
      story: { type: "string" },
      ...Object.fromEntries(TOPIC_CATEGORIES.map(category => [FIELDS[category.key], {
        type: "array", maxItems: category.max, items: { type: "string", enum: activeTopicTags(category.key).map(tag => tag.key) },
      }])),
    },
    required: ["n", "story", ...Object.values(FIELDS)],
  };
  return { type: "object", properties: { videos: { type: "array", items: entry, minItems: count, maxItems: count } }, required: ["videos"] };
}

/** One AI call for the whole batch; returns tags per video id (missing entries are left out). */
export async function classifyThumbnailBatch(videos: BackfillVideo[]) {
  const grid = await buildThumbnailGrid(videos);
  let response: Response;
  try {
    response = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(180000),
      body: JSON.stringify({
        model: TOPIC_MODEL, stream: false, think: false, format: batchSchema(videos.length), keep_alive: "30m",
        messages: [{ role: "user", content: buildThumbnailPrompt(videos), images: [grid.toString("base64")] }],
        options: { temperature: 0.1, num_ctx: 8192, num_predict: 300 * videos.length },
      }),
    });
  } catch (error) {
    throw new OllamaUnavailableError(`Không kết nối được Ollama tại ${OLLAMA_URL}: ${(error as Error).message}`);
  }
  if (!response.ok) {
    if (response.status === 404) throw new OllamaUnavailableError(`Ollama chưa có model ${TOPIC_MODEL}. Chạy: ollama pull ${TOPIC_MODEL}`);
    throw new Error(`Ollama lỗi ${response.status}: ${(await response.text().catch(() => "")).slice(0, 200)}`);
  }
  const body = await response.json() as { message?: { content?: string } };
  const parsed = JSON.parse(body.message?.content || "{}") as { videos?: ({ n?: number; story?: string } & Record<string, unknown>)[] };
  const results = new Map<string, ReturnType<typeof normalizeTopicTags>>();
  (parsed.videos ?? []).forEach((entry, index) => {
    const video = videos[(Number.isInteger(entry.n) ? entry.n! : index + 1) - 1];
    if (!video || results.has(video.id)) return;
    results.set(video.id, withTitleTags(dropUnsupportedTags(normalizeTopicTags(entry), { title: video.title, text: entry.story ?? "" }, { relaxed: true }), video.title));
  });
  return results;
}

// Shared with the caption tagging loop: once YouTube blocks caption downloads, both stop for a while.
const CAPTION_COOLDOWN_KEY = "youtube-captions";
const CAPTION_COOLDOWN_MS = 30 * 60000;
const CAPTION_DELAY_MS = [5000, 10000];

/** Tags from the caption (stored or downloaded now); null when there is none to use. */
async function captionTags(video: BackfillVideo): Promise<TopicTags | null> {
  const row = await prisma.channelVideo.findUnique({ where: { id: video.id }, select: { caption: true, captionStatus: true } });
  let text = row?.captionStatus === "OK" ? row.caption : null;
  if (!text) {
    if (row && row.captionStatus !== "PENDING") return null;
    const cooldown = await prisma.apiCooldown.findUnique({ where: { key: CAPTION_COOLDOWN_KEY } });
    if (cooldown && cooldown.until > new Date()) return null;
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
    if (!ok) return null;
    text = caption.text;
  }
  return classifyTopics({ title: video.title, text, source: "CAPTION" });
}

async function tagBatch(videos: BackfillVideo[]) {
  const fromCaption = new Map<string, TopicTags>();
  for (const video of videos) {
    if (!isGenericTitle(video.title)) continue;
    try {
      const tags = await captionTags(video);
      if (tags) fromCaption.set(video.id, tags);
    } catch (error) {
      if (error instanceof OllamaUnavailableError) throw error;
    }
  }
  const byThumbnail = videos.filter(video => !fromCaption.has(video.id));
  let results: Awaited<ReturnType<typeof classifyThumbnailBatch>>;
  try {
    results = byThumbnail.length ? await classifyThumbnailBatch(byThumbnail) : new Map();
  } catch (error) {
    if (error instanceof OllamaUnavailableError) throw error;
    results = new Map();
  }
  for (const [id, tags] of fromCaption) results.set(id, tags);
  for (const video of videos) {
    const tags = results.get(video.id);
    const source = fromCaption.has(video.id) ? "CAPTION" : "THUMBNAIL";
    if (!tags) {
      const reason = "AI không trả kết quả cho video này.";
      await prisma.channelVideo.update({ where: { id: video.id }, data: {
        topicStatus: "ERROR", topicAttempts: { increment: 1 }, topicError: reason,
      } });
      await log("ERROR", reason, video);
      continue;
    }
    const rows = Object.entries(tags).flatMap(([category, list]) => list.map(tag => ({ videoId: video.id, category, tag })));
    const labels = rows.map(row => topicTagLabel(row.tag)).join(", ");
    await prisma.$transaction([
      prisma.videoTopicTag.deleteMany({ where: { videoId: video.id } }),
      prisma.videoTopicTag.createMany({ data: rows, skipDuplicates: true }),
      prisma.channelVideo.update({ where: { id: video.id }, data: {
        topicStatus: "DONE", topicSource: source, topicModel: TOPIC_MODEL, topicError: null, topicAnalyzedAt: new Date(),
      } }),
    ]);
    const how = source === "CAPTION" ? " (tiêu đề chung chung, phân tích từ caption)" : "";
    await log("INFO", (rows.length ? "Đã gắn tag" : "Không tìm thấy tag phù hợp") + how, video, labels);
  }
  return results.size;
}

export async function runBackfillLoop(shouldStop: () => boolean) {
  if (process.env.TOPIC_ANALYSIS_ENABLED === "false") return;
  console.info("[Topics] Thumbnail backfill loop started");
  // Logged state changes only, so the log reads "started / stopped / finished" instead of one line per poll.
  let state: "idle" | "running" | "finished" = "idle";
  let batches = 0;
  while (!shouldStop()) {
    try {
      const settings = await getBackfillSettings();
      if (!backfillActive(settings)) {
        if (state === "running") await log("INFO", "Tạm dừng: ngoài khung giờ chạy hoặc đã tắt.");
        state = "idle";
        await pause(30000);
        continue;
      }
      await refreshTagOverrides();
      const gridSize = (BACKFILL_GRID_SIZES as readonly number[]).includes(settings.gridSize) ? settings.gridSize : 1;
      const videos = await nextBackfillVideos(settings.perChannel, gridSize);
      if (!videos.length) {
        if (state !== "finished") await log("INFO", `Đã gắn tag xong ${settings.perChannel} video nhiều view nhất của mọi kênh.`);
        state = "finished";
        await pause(60000);
        continue;
      }
      if (state !== "running") await log("INFO", `Bắt đầu chạy: ${settings.perChannel} video/kênh, ${gridSize} ảnh mỗi lần gọi AI.`);
      state = "running";
      const tagged = await tagBatch(videos);
      await prisma.topicBackfill.update({ where: { id: BACKFILL_ID }, data: { lastBatchAt: new Date(), lastError: null, processed: { increment: tagged } } });
      if (++batches % 100 === 0) {
        await prisma.$executeRaw`DELETE FROM "topic_backfill_logs" WHERE id <= (SELECT max(id) FROM "topic_backfill_logs") - ${LOG_KEEP}`;
      }
    } catch (error) {
      const message = (error as Error).message.slice(0, 300);
      console.warn("[Topics] Backfill batch failed:", message);
      await log("ERROR", error instanceof OllamaUnavailableError ? `${message} Thử lại sau 2 phút.` : message);
      await prisma.topicBackfill.updateMany({ where: { id: BACKFILL_ID }, data: { lastError: message, lastBatchAt: new Date() } }).catch(() => {});
      await pause(error instanceof OllamaUnavailableError ? 120000 : 15000);
    }
  }
}
