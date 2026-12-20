import prisma from "../prisma";
import { MIN_VIDEO_DURATION_SECONDS } from "../services/youtubeVideos";
import { EMBED_MODEL, OllamaUnavailableError, embedTexts } from "../ollama";
import { matchNewVideos, matchPendingTags, rematchAllTags } from "./matching";
import { refreshTitleTerms } from "./terms";
import { toSql, videoText } from "./vectors";

const BATCH = 32;
const TERMS_EVERY_MS = 24 * 3600000;

async function pause(ms: number, stopping: () => boolean) {
  const until = Date.now() + ms;
  while (!stopping() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, Math.min(1000, until - Date.now())));
}

/** Embeds the next long videos with no embedding yet, channels of groups that have tags first. */
async function embedNextBatch() {
  const rows = await prisma.$queryRaw<{ id: string; title: string; description: string }[]>`
    SELECT v."id", v."title", v."description" FROM "channel_videos" v
    WHERE v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS}
      AND NOT EXISTS (SELECT 1 FROM "video_embeddings" e WHERE e."videoId" = v."id")
    ORDER BY EXISTS (SELECT 1 FROM "group_channels" gc JOIN "group_tags" t ON t."groupId" = gc."groupId"
                     WHERE gc."channelId" = v."channelId") DESC, v."viewCount" DESC, v."id"
    LIMIT ${BATCH}`;
  if (!rows.length) return 0;
  const vectors = await embedTexts(rows.map(row => videoText(row.title, row.description)));
  const ids = rows.map(row => row.id);
  await prisma.$executeRaw`
    INSERT INTO "video_embeddings" ("videoId", "model", "vec")
    SELECT id, ${EMBED_MODEL}, vec::halfvec FROM unnest(${ids}::text[], ${vectors.map(toSql)}::text[]) AS d(id, vec)
    ON CONFLICT ("videoId") DO NOTHING`;
  await matchNewVideos(ids);
  return rows.length;
}

/** Loads all video embeddings into Postgres memory: a cold read of the whole table takes seconds. */
async function prewarm() {
  try {
    await prisma.$queryRaw`SELECT pg_prewarm('video_embeddings')::int AS "pages"`;
  } catch (error) {
    console.warn("[Tags] pg_prewarm unavailable:", (error as Error).message);
  }
}

/**
 * Background work for group tags. The only model use is embedding each new video and each new title word
 * once (bge-m3, ~70 texts a second); sorting videos into tags is plain SQL.
 */
export async function runGroupTagLoops(stopping: () => boolean) {
  console.info("[Tags] Group tag loop started");
  await prewarm();
  let done = 0;
  let termsAt = 0;
  while (!stopping()) {
    let embedded = 0;
    try {
      await matchPendingTags();
      embedded = await embedNextBatch();
      done += embedded;
      // Title words: once at start, then daily, when no video is waiting.
      if (!embedded && Date.now() - termsAt > TERMS_EVERY_MS) {
        const added = await refreshTitleTerms(stopping);
        if (added) {
          console.info(`[Tags] Added ${added} title words`);
          await rematchAllTags(stopping);
        }
        termsAt = Date.now();
      }
      if (embedded && done % 2048 < BATCH) console.info(`[Tags] Embedded ${done} videos this run`);
    } catch (error) {
      console.error("[Tags] Group tag work failed:", (error as Error).message);
      await pause(error instanceof OllamaUnavailableError ? 60000 : 10000, stopping);
      continue;
    }
    if (!embedded) await pause(10000, stopping);
  }
}
