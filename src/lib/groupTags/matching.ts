import { Prisma } from "@prisma/client";
import prisma from "../prisma";
import { MIN_VIDEO_DURATION_SECONDS } from "../services/youtubeVideos";
import { EMBED_MODEL, embedTexts } from "../ollama";
import { sameMeaningTerms } from "./terms";
import { fromSql, normalize, tagText, toSql } from "./vectors";

// No AI model judges videos. A video is in a tag when either
//  - its title contains the tag's name, or a title word that means the same (terms.ts), as whole words, or
//  - its embedding is clearly closer to the tag than usual (pgvector, inside Postgres).
// The only model call is embedding a tag's text, once per distinct text across all groups (tag_embeddings).
//
// bge-m3 gives unrelated videos different score levels per tag, so the bar is set from the tag's own spread
// over a fixed random video sample (mean + z·sd) with a low floor. Measured with ten tags on a 58k-video
// group (Dec 2026): at z 2 most videos without the tag's word were off topic ("neighbour": 25% had it), at
// z 3 most on-topic ones were lost. 2.5 sits between, and the title rule brings back the ones it misses.
const MATCH_Z = 2.5;
const MATCH_MIN = 0.43;
// When title words already find most of a tag, what the embedding adds at 2.5 is nearly all off topic.
const STRICT_Z = 3;
const STRICT_WORD_SHARE = 0.75;
/** Two tags of one group closer than this mean the same thing (the owner is asked before adding). */
export const SAME_TAG = 0.82;

/** How far the owner's own picks pull the tag (1 = as much as its text), reached from LEARN_FULL_AT picks on. */
const LEARN_WEIGHT = 0.5;
const LEARN_FULL_AT = 4;
const SAMPLE_TARGET = 3000;

function thresholdFor(mean: number, sd: number, z = MATCH_Z) {
  return Math.max(MATCH_MIN, mean + z * sd);
}

/** Postgres regex for phrases as whole words in a title, plurals included; null when all are too short to mean much. */
export function titlePattern(phrases: string[]) {
  const parts = phrases
    .map(phrase => phrase.trim().split(/[\s-]+/).filter(Boolean).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .filter(words => words.join("").length >= 3)
    // Any word of a phrase may take a plural ("Sovereigns Citizen" is still "sovereign citizen").
    .map(words => words.join("(s|es)?[\\s-]+"));
  return parts.length ? `(^|\\W)(${[...new Set(parts)].join("|")})(s|es)?($|\\W)` : null;
}

/** The tag's name and the title words that mean the same, with and without its description. */
async function tagPattern(name: string, description: string) {
  const texts = description.trim() ? ["", description] : [""];
  const found = await Promise.all(texts.map(async text => sameMeaningTerms(name, await textVector(name, text), part => textVector(part, ""))));
  return titlePattern([name, ...found.flat()]);
}

/** Embedding of a tag text; the same words (any case) in any group are embedded only once. */
export async function textVector(name: string, description: string) {
  const text = tagText(name, description);
  const key = `${EMBED_MODEL}|${text.toLowerCase()}`;
  const [hit] = await prisma.$queryRaw<{ vec: string }[]>`SELECT "vec"::text AS "vec" FROM "tag_embeddings" WHERE "key" = ${key}`;
  if (hit) return fromSql(hit.vec);
  const [vector] = await embedTexts([text]);
  await prisma.$executeRaw`
    INSERT INTO "tag_embeddings" ("key", "model", "vec") VALUES (${key}, ${EMBED_MODEL}, ${toSql(vector)}::halfvec)
    ON CONFLICT ("key") DO NOTHING`;
  return vector;
}

/**
 * The tag's text vector pulled toward the videos the owner put in it (Rocchio, positive side only): a few
 * picks teach the tag what the owner means, with no model call. Videos taken out only leave the tag; pushing
 * the vector away from them was tried and shrank a 2,000-video tag to 93 after three removals, because a
 * removed video is usually close to the topic itself.
 */
async function learnedVector(tagId: string, base: Float32Array) {
  const rows = await prisma.$queryRaw<{ vec: string }[]>`
    SELECT e."vec"::text AS "vec" FROM "group_video_tags" g
    JOIN "video_embeddings" e ON e."videoId" = g."videoId"
    WHERE g."tagId" = ${tagId} AND g."source" = 'MANUAL' AND g."state" = 'MATCH'`;
  if (!rows.length) return base;
  const result = Float32Array.from(base);
  const scale = (LEARN_WEIGHT * Math.min(1, rows.length / LEARN_FULL_AT)) / rows.length;
  for (const row of rows) {
    const vector = fromSql(row.vec);
    for (let i = 0; i < result.length; i++) result[i] += scale * vector[i];
  }
  return normalize(result);
}

/** Mean and spread of a vector's scores over a fixed random sample of the video library. */
async function spread(vector: string) {
  const [{ rows }] = await prisma.$queryRaw<{ rows: number }[]>`
    SELECT GREATEST(reltuples, 0)::int AS "rows" FROM pg_class WHERE oid = 'video_embeddings'::regclass`;
  const every = Math.max(1, Math.round(rows / SAMPLE_TARGET));
  const [stats] = await prisma.$queryRaw<{ mean: number | null; sd: number | null; count: number }[]>`
    SELECT AVG(s)::float AS "mean", STDDEV_POP(s)::float AS "sd", COUNT(*)::int AS "count"
    FROM (SELECT -("vec" <#> ${vector}::halfvec) AS s FROM "video_embeddings"
          WHERE abs(hashtext("videoId")) % ${every} = 0) sample`;
  if (!stats || stats.count < 100 || stats.mean == null || stats.sd == null) return { mean: 0.38, sd: 0.06 };
  return { mean: stats.mean, sd: Math.max(0.02, stats.sd) };
}

/**
 * Rebuilds one tag: its vector (text + the owner's picks), its bar, then the sort of its group. The scoring
 * is a read-only query (Postgres runs it in parallel; an INSERT … SELECT would not), and only the difference
 * is written: videos that left the bar go, new ones come in, the owner's own picks are never touched. The
 * writes run under a per-tag lock (the web app and the worker may both touch a tag).
 */
async function refreshOnce(tagId: string) {
  const tag = await prisma.groupTag.findUnique({ where: { id: tagId }, select: { groupId: true, name: true, description: true } });
  if (!tag) return 0;
  const vector = toSql(await learnedVector(tagId, await textVector(tag.name, tag.description)));
  const [{ mean, sd }, pattern] = await Promise.all([spread(vector), tagPattern(tag.name, tag.description)]);
  let threshold = thresholdFor(mean, sd);
  let scored = await prisma.$queryRaw<{ videoId: string; score: number; word: boolean }[]>`
    SELECT e."videoId", -(e."vec" <#> ${vector}::halfvec) AS "score", COALESCE(v."title" ~* ${pattern}::text, false) AS "word"
    FROM "group_channels" gc
    JOIN "channel_videos" v ON v."channelId" = gc."channelId" AND v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS}
    JOIN "video_embeddings" e ON e."videoId" = v."id"
    WHERE gc."groupId" = ${tag.groupId} AND (-(e."vec" <#> ${vector}::halfvec) >= ${threshold} OR v."title" ~* ${pattern}::text)`;
  if (scored.length && scored.filter(row => row.word).length >= scored.length * STRICT_WORD_SHARE) {
    threshold = thresholdFor(mean, sd, STRICT_Z);
    scored = scored.filter(row => row.word || row.score >= threshold);
  }
  const keep = new Set(scored.map(row => row.videoId));
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tagId}))`;
    await tx.$executeRaw`
      UPDATE "group_tags" SET "vec" = ${vector}::halfvec, "refMean" = ${mean}, "refSd" = ${sd}, "threshold" = ${threshold}, "pattern" = ${pattern},
        "matchedAt" = now() WHERE "id" = ${tagId}`;
    const existing = await tx.groupVideoTag.findMany({ where: { tagId }, select: { videoId: true, source: true } });
    const present = new Set(existing.map(row => row.videoId));
    // Only the bar's own picks move with the bar: the owner's and the night review's (review.ts) stay.
    const gone = existing.filter(row => row.source === "AUTO" && !keep.has(row.videoId)).map(row => row.videoId);
    const added = scored.filter(row => !present.has(row.videoId));
    if (gone.length) await tx.$executeRaw`DELETE FROM "group_video_tags" WHERE "tagId" = ${tagId} AND "source" = 'AUTO' AND "videoId" = ANY(${gone})`;
    if (added.length) {
      await tx.$executeRaw`
        INSERT INTO "group_video_tags" ("tagId", "videoId", "score", "state", "source", "updatedAt")
        SELECT ${tagId}, id, score, 'MATCH', 'AUTO', now()
        FROM unnest(${added.map(row => row.videoId)}::text[], ${added.map(row => row.score)}::float8[]) AS d(id, score)
        ON CONFLICT ("tagId", "videoId") DO NOTHING`;
    }
  }, { maxWait: 60000, timeout: 60000 });
  return scored.length;
}

// Sorting is cheap (well under a second for the largest group) but each one holds a database connection,
// so at most a few run at once in this process and the rest wait their turn. Requests for a tag that is
// already being sorted are folded into one more pass after it, never queued one by one.
const MAX_PARALLEL = 3;
let active = 0;
const queue: (() => void)[] = [];
const runs = new Map<string, { again: boolean; promise: Promise<number> }>();

async function inTurn<T>(work: () => Promise<T>) {
  if (active >= MAX_PARALLEL) await new Promise<void>(resolve => queue.push(resolve));
  active++;
  try {
    return await work();
  } finally {
    active--;
    queue.shift()?.();
  }
}

/** Rebuilds a tag (vector, bar, sort); returns how many videos it holds automatically. */
export function refreshTag(tagId: string): Promise<number> {
  const running = runs.get(tagId);
  if (running) {
    running.again = true;
    return running.promise;
  }
  const run = { again: false, promise: Promise.resolve(0) };
  run.promise = (async () => {
    try {
      let count = 0;
      do {
        run.again = false;
        count = await inTurn(() => refreshOnce(tagId));
      } while (run.again);
      return count;
    } finally {
      runs.delete(tagId);
    }
  })();
  runs.set(tagId, run);
  return run.promise;
}

/** Freshly embedded videos: sorts them into the tags of every group that holds their channel. */
export async function matchNewVideos(videoIds: string[]) {
  if (!videoIds.length) return 0;
  const tags = await prisma.groupTag.findMany({
    where: { matchedAt: { not: null }, group: { channels: { some: { channel: { videos: { some: { id: { in: videoIds } } } } } } } },
    select: { id: true },
  });
  if (!tags.length) return 0;
  for (let attempt = 1; ; attempt++) {
    try {
      // A video embedded again (its title changed) first leaves the topics it was sorted into before,
      // and the night review reads it again.
      const [, added] = await prisma.$transaction([
        prisma.$executeRaw`DELETE FROM "group_video_tags" WHERE "source" IN ('AUTO', 'AI') AND "videoId" = ANY(${videoIds})`,
        prisma.$executeRaw`
        INSERT INTO "group_video_tags" ("tagId", "videoId", "score", "state", "source", "updatedAt")
        SELECT t."id", e."videoId", -(e."vec" <#> t."vec"), 'MATCH', 'AUTO', now()
        FROM "group_tags" t
        JOIN "group_channels" gc ON gc."groupId" = t."groupId"
        JOIN "channel_videos" v ON v."channelId" = gc."channelId" AND v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS}
        JOIN "video_embeddings" e ON e."videoId" = v."id"
        WHERE t."id" = ANY(${tags.map(tag => tag.id)}) AND t."vec" IS NOT NULL AND v."id" = ANY(${videoIds}) AND (-(e."vec" <#> t."vec") >= t."threshold" OR v."title" ~* t."pattern")
        ON CONFLICT ("tagId", "videoId") DO NOTHING`,
      ]);
      return added;
    } catch (error) {
      // A tag being re-sorted at the same moment can deadlock this insert; it is safe to run again.
      if (attempt >= 3 || !/deadlock/i.test(String((error as Error).message) + JSON.stringify((error as { cause?: unknown }).cause ?? ""))) throw error;
      await new Promise(resolve => setTimeout(resolve, 200 * attempt));
    }
  }
}

/**
 * Tags that still need a pass: never prepared (Ollama was down when they were added), or a channel joined
 * their group after the last pass. Returns how many were handled.
 */
export async function matchPendingTags(limit = 10) {
  const tags = await prisma.$queryRaw<{ id: string }[]>`
    SELECT t."id" FROM "group_tags" t
    WHERE t."matchedAt" IS NULL OR t."vec" IS NULL OR t."threshold" IS NULL
      OR EXISTS (SELECT 1 FROM "group_channels" gc WHERE gc."groupId" = t."groupId" AND gc."assignedAt" > t."matchedAt")
    ORDER BY t."createdAt" LIMIT ${limit}`;
  for (const tag of tags) await refreshTag(tag.id);
  return tags.length;
}

/** Re-sorts every tag, after new title words may have given some of them more same-meaning words. */
export async function rematchAllTags(stopping: () => boolean) {
  const tags = await prisma.groupTag.findMany({ select: { id: true }, orderBy: { createdAt: "asc" } });
  for (const tag of tags) {
    if (stopping()) return;
    await refreshTag(tag.id);
  }
}

/** The closest other tag of the group, when it means the same thing as `vector`. */
export async function sameMeaning(groupId: string, vector: Float32Array, exceptId?: string) {
  const [best] = await prisma.$queryRaw<{ name: string; score: number }[]>`
    SELECT "name", -("vec" <#> ${toSql(vector)}::halfvec) AS "score" FROM "group_tags"
    WHERE "groupId" = ${groupId} AND "vec" IS NOT NULL ${exceptId ? Prisma.sql`AND "id" <> ${exceptId}` : Prisma.empty}
    ORDER BY "score" DESC LIMIT 1`;
  return best && best.score >= SAME_TAG ? best.name : null;
}
