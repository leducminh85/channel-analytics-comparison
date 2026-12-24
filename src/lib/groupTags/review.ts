import prisma from "../prisma";
import { OLLAMA_URL, OllamaUnavailableError } from "../ollama";
import { MIN_VIDEO_DURATION_SECONDS } from "../services/youtubeVideos";
import { textVector } from "./matching";
import { sameMeaningTerms } from "./terms";

// Each night a local chat model reads the videos whose score sits close to a topic's bar, where the
// embedding cannot tell "airline passengers refusing baggage fees" (airport) from "cruise passengers"
// (not airport). It puts missed videos in and takes wrong ones out. Its verdict is kept as source 'AI'
// (state MATCH or REJECTED), so a pair is read once and the daytime sorting leaves it alone. A verdict that
// flips the daytime sorting is marked aiChanged: the owner sees those the next day and can undo them.
// Never touched: videos the group's owner put in or took out of any of the group's topics by hand.
//
// Measured on 6 topics (Dec 2026, qwen3.5:9b, RTX 3060): about 0.55 s a video. Without thinking, but with
// sure examples of the topic and a "what kind of person or place" field per title, it told hotel guests
// from airline passengers and ex-girlfriends from girlfriends; with thinking it was slower and often
// ran out of tokens before answering.
export const REVIEW_MODEL = process.env.TAG_REVIEW_MODEL || "qwen3.5:9b";
/** Score band read by the model, around the topic's bar; videos further off are clear either way. */
const BELOW = 0.07;
const ABOVE = 0.03;
const BATCH = 10;
const EXAMPLES = 8;
/** A topic with fewer sure examples gives the model nothing to compare with. */
const MIN_EXAMPLES = 3;
/** Hours, Vietnam time (UTC+7), when reviews run: [start, end). */
const [START_HOUR, END_HOUR] = (process.env.TAG_REVIEW_HOURS || "1-6").split("-").map(Number);

export function inReviewWindow(now = new Date()) {
  const hour = (now.getUTCHours() + 7) % 24;
  return START_HOUR <= END_HOUR ? hour >= START_HOUR && hour < END_HOUR : hour >= START_HOUR || hour < END_HOUR;
}

type Candidate = { videoId: string; title: string; score: number };
type Verdict = { n: number; kind: string; topicKind: string; belongs: boolean };

/** Up to BATCH videos of one topic waiting for a verdict, closest to the bar first. */
async function candidates(tagId: string) {
  return prisma.$queryRaw<Candidate[]>`
    SELECT v."id" AS "videoId", v."title", -(e."vec" <#> t."vec") AS "score"
    FROM "group_tags" t
    JOIN "group_channels" gc ON gc."groupId" = t."groupId"
    JOIN "channel_videos" v ON v."channelId" = gc."channelId" AND v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS}
    JOIN "video_embeddings" e ON e."videoId" = v."id"
    WHERE t."id" = ${tagId}
      AND -(e."vec" <#> t."vec") BETWEEN t."threshold" - ${BELOW} AND t."threshold" + ${ABOVE}
      -- A title word decides on its own.
      AND NOT COALESCE(v."title" ~* t."pattern", false)
      AND NOT EXISTS (SELECT 1 FROM "group_video_tags" g WHERE g."tagId" = t."id" AND g."videoId" = v."id" AND g."source" IN ('AI', 'MANUAL'))
      AND NOT EXISTS (SELECT 1 FROM "group_video_tags" g JOIN "group_tags" o ON o."id" = g."tagId"
                      WHERE g."videoId" = v."id" AND g."source" = 'MANUAL' AND o."groupId" = t."groupId")
    ORDER BY abs(-(e."vec" <#> t."vec") - t."threshold"), v."id"
    LIMIT ${BATCH}`;
}

/** Titles that surely belong: the owner's picks, then title-word matches, then the closest. */
async function examples(tagId: string) {
  const rows = await prisma.$queryRaw<{ title: string }[]>`
    SELECT v."title" FROM "group_video_tags" g
    JOIN "group_tags" t ON t."id" = g."tagId"
    JOIN "channel_videos" v ON v."id" = g."videoId"
    JOIN "video_embeddings" e ON e."videoId" = v."id"
    WHERE g."tagId" = ${tagId} AND g."state" = 'MATCH'
    ORDER BY (g."source" = 'MANUAL') DESC, COALESCE(v."title" ~* t."pattern", false) DESC, -(e."vec" <#> t."vec") DESC
    LIMIT ${EXAMPLES}`;
  return rows.map(row => row.title);
}

function prompt(name: string, english: string | undefined, sure: string[], titles: string[]) {
  return `Topic: "${name}"${english ? ` (in English: ${english})` : ""}
Titles that surely belong to this topic:
${sure.map(title => `- ${title}`).join("\n")}

For each new title below:
1. "kind": the main kind of person or place the video is about, in 2-4 words (for example "airline passengers", "hotel guests", "ex-girlfriends", "current girlfriends").
2. "topicKind": the kind of person or place the topic is about, judged from the examples above.
3. "belongs": true only if "kind" is the same kind as "topicKind". A related but different kind (passengers vs hotel guests, girlfriend vs ex-girlfriend, ex-girlfriend vs ex-wife, entitled people vs sovereign citizens) is false. A place topic includes anything clearly happening there (an airport topic includes flights, boarding, baggage, airline passengers). If unclear, false.

New titles:
${titles.map((title, index) => `${index + 1}. ${title}`).join("\n")}`;
}

async function ask(text: string): Promise<Verdict[]> {
  let response: Response;
  try {
    response = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(180000),
      body: JSON.stringify({
        model: REVIEW_MODEL, stream: false, think: false, keep_alive: "10m", options: { temperature: 0 },
        format: {
          type: "object", required: ["videos"],
          properties: { videos: { type: "array", items: { type: "object", required: ["n", "kind", "topicKind", "belongs"],
            properties: { n: { type: "integer" }, kind: { type: "string" }, topicKind: { type: "string" }, belongs: { type: "boolean" } } } } },
        },
        messages: [{ role: "user", content: text }],
      }),
    });
  } catch (error) {
    throw new OllamaUnavailableError(`Không kết nối được Ollama tại ${OLLAMA_URL}: ${(error as Error).message}`);
  }
  if (response.status === 404) throw new OllamaUnavailableError(`Ollama chưa có model ${REVIEW_MODEL}. Chạy: ollama pull ${REVIEW_MODEL}`);
  if (!response.ok) throw new Error(`Ollama lỗi ${response.status}`);
  const body = await response.json() as { message?: { content?: string } };
  try {
    const videos = (JSON.parse(body.message?.content ?? "") as { videos?: Verdict[] }).videos;
    return Array.isArray(videos) ? videos : [];
  } catch {
    return [];
  }
}

/** Saves verdicts; a pair the owner set by hand meanwhile (on this topic or any other of the group) is left as it is. */
async function save(tagId: string, rows: { videoId: string; score: number; belongs: boolean }[]) {
  if (!rows.length) return;
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tagId}))`;
    await tx.$executeRaw`
      INSERT INTO "group_video_tags" ("tagId", "videoId", "score", "state", "source", "aiChanged", "updatedAt")
      SELECT ${tagId}, d.id, d.score, CASE WHEN d.belongs THEN 'MATCH' ELSE 'REJECTED' END, 'AI',
             -- A change: the daytime sorting had it the other way.
             d.belongs <> EXISTS (SELECT 1 FROM "group_video_tags" a WHERE a."tagId" = ${tagId} AND a."videoId" = d.id AND a."state" = 'MATCH'),
             now()
      FROM unnest(${rows.map(row => row.videoId)}::text[], ${rows.map(row => row.score)}::float8[], ${rows.map(row => row.belongs)}::boolean[]) AS d(id, score, belongs)
      WHERE NOT EXISTS (SELECT 1 FROM "group_video_tags" g JOIN "group_tags" o ON o."id" = g."tagId"
                        JOIN "group_tags" mine ON mine."id" = ${tagId}
                        WHERE g."videoId" = d.id AND g."source" = 'MANUAL' AND o."groupId" = mine."groupId")
      ON CONFLICT ("tagId", "videoId") DO UPDATE SET "state" = EXCLUDED."state", "source" = 'AI', "aiChanged" = EXCLUDED."aiChanged", "updatedAt" = now()
      WHERE "group_video_tags"."source" <> 'MANUAL'`;
  });
}

/** Reads one batch of one topic; returns how many videos got a verdict, or null when the topic has nothing to read. */
export async function reviewTagBatch(tagId: string) {
  const tag = await prisma.groupTag.findUnique({ where: { id: tagId }, select: { name: true, description: true, threshold: true, matchedAt: true } });
  if (!tag?.threshold || !tag.matchedAt) return null;
  const batch = await candidates(tagId);
  if (!batch.length) return null;
  const sure = await examples(tagId);
  if (sure.length < MIN_EXAMPLES) return null;
  const [english] = await sameMeaningTerms(tag.name, await textVector(tag.name, ""), part => textVector(part, ""));
  const verdicts = await ask(prompt(tag.name, english, sure, batch.map(row => row.title)));
  const rows = batch.flatMap((row, index) => {
    const verdict = verdicts.find(item => item.n === index + 1);
    // No answer for a title: it waits for another night.
    return verdict && typeof verdict.belongs === "boolean" ? [{ videoId: row.videoId, score: row.score, belongs: verdict.belongs }] : [];
  });
  await save(tagId, rows);
  return rows.length;
}

async function pause(ms: number, stopping: () => boolean) {
  const until = Date.now() + ms;
  while (!stopping() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, Math.min(1000, until - Date.now())));
}

/** At night, goes through every topic until no video near a bar is left without a verdict. */
export async function runTagReviewLoop(stopping: () => boolean) {
  console.info(`[Review] ${REVIEW_MODEL}, ${START_HOUR}:00-${END_HOUR}:00 UTC+7`);
  while (!stopping()) {
    if (!inReviewWindow()) {
      await pause(300000, stopping);
      continue;
    }
    let read = 0;
    try {
      const tags = await prisma.groupTag.findMany({ where: { matchedAt: { not: null } }, select: { id: true }, orderBy: { createdAt: "asc" } });
      for (const tag of tags) {
        // Each topic until it is done: one model, warm, on one topic's examples.
        for (let count = await reviewTagBatch(tag.id); count !== null && !stopping() && inReviewWindow(); count = await reviewTagBatch(tag.id)) {
          read += count;
          if (!count) break; // the model answered nothing usable; try again another night
        }
        if (stopping() || !inReviewWindow()) break;
      }
      if (read) console.info(`[Review] ${read} videos read`);
    } catch (error) {
      console.error("[Review] Failed:", (error as Error).message);
      await pause(error instanceof OllamaUnavailableError ? 600000 : 60000, stopping);
      continue;
    }
    // Nothing left: new videos come with the daily update, look again later in the night.
    if (!read) await pause(600000, stopping);
  }
}
