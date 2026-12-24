"use server";

import { getServerSession } from "next-auth";
import { Prisma } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { getGroupAccess, getSessionUserId, isAdminSession } from "@/lib/groupAccess";
import { MIN_VIDEO_DURATION_SECONDS } from "@/lib/services/youtubeVideos";
import { publicationRange } from "@/lib/videoFilters";
import { OllamaUnavailableError } from "@/lib/ollama";
import { refreshTag, sameMeaning, textVector } from "@/lib/groupTags/matching";

export type TagRangeInput = { months?: number; startDate?: string; endDate?: string };
type Scope = TagRangeInput & { groupId: string; channelId?: string };

const MAX_TAGS = 60;
const VIDEO_PAGE = 24;

/** Everyone with access reads; only the group owner changes tags (shared users and admins only look). */
async function authorize(groupId: string, write = false) {
  const session = await getServerSession(authOptions);
  const userId = getSessionUserId(session);
  if (!userId) throw new Error("Vui lòng đăng nhập.");
  const role = await getGroupAccess(groupId, userId);
  if (write ? role !== "OWNER" : !role && !isAdminSession(session)) throw new Error("Không có quyền");
  const links = await prisma.groupChannel.findMany({ where: { groupId }, select: { channelId: true, assignedAt: true } });
  return {
    canEdit: role === "OWNER",
    // Only admins see and undo what the night review changed.
    isAdmin: isAdminSession(session),
    channelIds: links.map(link => link.channelId),
    lastAdded: links.reduce((last, link) => Math.max(last, link.assignedAt.getTime()), 0),
  };
}

function scopeChannels(channelIds: string[], channelId?: string) {
  if (!channelId) return channelIds;
  if (!channelIds.includes(channelId)) throw new Error("Kênh không thuộc nhóm này.");
  return [channelId];
}

function rangeSql(input: TagRangeInput) {
  let from: Date | null = null;
  let to: Date | null = null;
  if (input.startDate || input.endDate) {
    const range = publicationRange(input.startDate, input.endDate);
    from = range.gte ?? null;
    to = range.lt ?? null;
  } else {
    const months = Math.floor(Number(input.months) || 0);
    if (months > 0) {
      from = new Date();
      from.setMonth(from.getMonth() - Math.min(months, 120));
    }
  }
  return Prisma.sql`${from ? Prisma.sql`AND v."publishedAt" >= ${from}` : Prisma.empty}
    ${to ? Prisma.sql`AND v."publishedAt" < ${to}` : Prisma.empty}`;
}

function cleanText(value: unknown, max: number) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

export async function getGroupTagOverview(input: Scope) {
  const access = await authorize(input.groupId);
  const channelIds = scopeChannels(access.channelIds, input.channelId);
  const where = rangeSql(input);
  const [tagRows, scopeRows, tags, aiRows] = await Promise.all([
    prisma.$queryRaw<{ id: string; videos: number; views: string }[]>`
      SELECT g."tagId" AS "id", COUNT(*)::int AS "videos", COALESCE(SUM(v."viewCount"), 0)::text AS "views"
      FROM "group_video_tags" g
      JOIN "group_tags" t ON t."id" = g."tagId" AND t."groupId" = ${input.groupId}
      JOIN "channel_videos" v ON v."id" = g."videoId"
      WHERE g."state" = 'MATCH' AND v."channelId" = ANY(${channelIds}) AND v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS} ${where}
      GROUP BY 1`,
    prisma.$queryRaw<{ total: number; embedded: number; totalViews: string; otherVideos: number; otherViews: string }[]>`
      SELECT COUNT(*)::int AS "total", COUNT(e."videoId")::int AS "embedded",
        COALESCE(SUM(v."viewCount") FILTER (WHERE e."videoId" IS NOT NULL), 0)::text AS "totalViews",
        COUNT(*) FILTER (WHERE e."videoId" IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM "group_video_tags" g JOIN "group_tags" t ON t."id" = g."tagId"
          WHERE g."videoId" = v."id" AND g."state" = 'MATCH' AND t."groupId" = ${input.groupId}))::int AS "otherVideos",
        COALESCE(SUM(v."viewCount") FILTER (WHERE e."videoId" IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM "group_video_tags" g JOIN "group_tags" t ON t."id" = g."tagId"
          WHERE g."videoId" = v."id" AND g."state" = 'MATCH' AND t."groupId" = ${input.groupId})), 0)::text AS "otherViews"
      FROM "channel_videos" v LEFT JOIN "video_embeddings" e ON e."videoId" = v."id"
      WHERE v."channelId" = ANY(${channelIds}) AND v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS} ${where}`,
    prisma.groupTag.findMany({
      where: { groupId: input.groupId },
      select: { id: true, name: true, description: true, matchedAt: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    access.isAdmin ? prisma.groupVideoTag.count({ where: { source: "AI", aiChanged: true, tag: { groupId: input.groupId } } }) : 0,
  ]);
  const stats = new Map(tagRows.map(row => [row.id, row]));
  const scope = scopeRows[0];
  return {
    canEdit: access.canEdit,
    tags: tags.map(tag => {
      const row = stats.get(tag.id);
      return {
        id: tag.id,
        name: tag.name,
        description: tag.description,
        // A channel that joined after the last sort is sorted within seconds by the worker.
        ready: Boolean(tag.matchedAt && tag.matchedAt.getTime() >= access.lastAdded),
        videos: row?.videos ?? 0,
        views: Number(row?.views ?? 0),
      };
    }).sort((a, b) => b.views - a.views || b.videos - a.videos),
    other: { videos: scope?.otherVideos ?? 0, views: Number(scope?.otherViews ?? 0) },
    // Each video once, however many topics it is in: the base of every percentage.
    total: { videos: scope?.embedded ?? 0, views: Number(scope?.totalViews ?? 0) },
    scope: { videos: scope?.total ?? 0, embedded: scope?.embedded ?? 0 },
    // Night-review changes not undone or overridden yet; null for everyone but admins.
    aiChanges: access.isAdmin ? aiRows : null,
  };
}

/** Videos in one tag (or "other": prepared videos in no tag), most viewed first, one page at a time. */
export async function listGroupTagVideos(input: Scope & { tagId: string; offset?: number }) {
  const access = await authorize(input.groupId);
  const channelIds = scopeChannels(access.channelIds, input.channelId);
  const offset = Math.max(0, Math.floor(Number(input.offset) || 0));
  const filter = input.tagId === "other"
    ? Prisma.sql`EXISTS (SELECT 1 FROM "video_embeddings" e WHERE e."videoId" = v."id") AND NOT EXISTS (
        SELECT 1 FROM "group_video_tags" g JOIN "group_tags" t ON t."id" = g."tagId"
        WHERE g."videoId" = v."id" AND g."state" = 'MATCH' AND t."groupId" = ${input.groupId})`
    : Prisma.sql`EXISTS (SELECT 1 FROM "group_video_tags" g JOIN "group_tags" t ON t."id" = g."tagId"
        WHERE g."videoId" = v."id" AND g."tagId" = ${input.tagId} AND g."state" = 'MATCH' AND t."groupId" = ${input.groupId})`;
  const rows = await prisma.$queryRaw<{ id: string; title: string; thumbnail: string | null; viewCount: string; publishedAt: Date | null; channelTitle: string }[]>`
    SELECT v."id", v."title", v."thumbnail", v."viewCount"::text AS "viewCount", v."publishedAt", c."title" AS "channelTitle"
    FROM "channel_videos" v JOIN "channels" c ON c."id" = v."channelId"
    WHERE v."channelId" = ANY(${channelIds}) AND v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS} ${rangeSql(input)} AND ${filter}
    ORDER BY v."viewCount" DESC, v."id" DESC
    OFFSET ${offset} LIMIT ${VIDEO_PAGE + 1}`;
  const page = rows.slice(0, VIDEO_PAGE);
  const tagRows = page.length ? await prisma.groupVideoTag.findMany({
    where: { videoId: { in: page.map(row => row.id) }, state: "MATCH", tag: { groupId: input.groupId } },
    select: { videoId: true, source: true, tag: { select: { id: true, name: true } } },
  }) : [];
  return {
    hasMore: rows.length > VIDEO_PAGE,
    videos: page.map(row => ({
      id: row.id,
      title: row.title,
      thumbnail: row.thumbnail,
      viewCount: row.viewCount,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      channelTitle: row.channelTitle,
      tags: tagRows.filter(tag => tag.videoId === row.id).map(tag => ({ id: tag.tag.id, name: tag.tag.name, manual: tag.source === "MANUAL" })),
    })),
  };
}

/** Embeds the tag text (cached per text); when Ollama is down the tag is saved anyway and the worker finishes it. */
async function embedOrDefer(name: string, description: string) {
  try {
    return await textVector(name, description);
  } catch (error) {
    if (error instanceof OllamaUnavailableError) return null;
    throw error;
  }
}

/** Sorts the group into the tag now; on failure the tag is left for the worker (matchedAt null). */
async function sortNow(tagId: string) {
  try {
    await refreshTag(tagId);
  } catch (error) {
    await prisma.groupTag.update({ where: { id: tagId }, data: { matchedAt: null } });
    if (!(error instanceof OllamaUnavailableError)) console.error("[Tags] Sorting a tag failed:", (error as Error).message);
  }
}

/**
 * Adds a tag and sorts the group's prepared videos into it right away. A tag that means the same as an
 * existing one is not added unless `force` (the owner confirmed). Input problems come back as `error`:
 * production builds hide the message of a thrown one.
 */
export async function createGroupTag(input: { groupId: string; name: string; description?: string; force?: boolean }) {
  await authorize(input.groupId, true);
  const name = cleanText(input.name, 60);
  const description = cleanText(input.description, 300);
  if (!name) return { created: false as const, error: "Nhập chủ đề." };
  if (await prisma.groupTag.findFirst({ where: { groupId: input.groupId, name: { equals: name, mode: "insensitive" } } })) return { created: false as const, error: `Đã có chủ đề "${name}".` };
  if (await prisma.groupTag.count({ where: { groupId: input.groupId } }) >= MAX_TAGS) return { created: false as const, error: `Mỗi nhóm tối đa ${MAX_TAGS} chủ đề.` };
  const vector = await embedOrDefer(name, description);
  if (vector && !input.force) {
    const similarTo = await sameMeaning(input.groupId, vector);
    if (similarTo) return { created: false as const, similarTo };
  }
  // matchedAt is set up front so the worker does not start the same pass; sortNow clears it on failure.
  const tag = await prisma.groupTag.create({
    data: { groupId: input.groupId, name, description, matchedAt: vector ? new Date() : null },
  });
  if (vector) await sortNow(tag.id);
  return { created: true as const, id: tag.id, deferred: !vector };
}

export async function updateGroupTag(input: { groupId: string; tagId: string; name: string; description?: string; force?: boolean }) {
  await authorize(input.groupId, true);
  const tag = await prisma.groupTag.findFirst({ where: { id: input.tagId, groupId: input.groupId } });
  if (!tag) throw new Error("Không tìm thấy chủ đề.");
  const name = cleanText(input.name, 60);
  const description = cleanText(input.description, 300);
  if (!name) return { updated: false as const, error: "Nhập chủ đề." };
  if (name === tag.name && description === tag.description) return { updated: true as const };
  if (await prisma.groupTag.findFirst({ where: { groupId: input.groupId, id: { not: tag.id }, name: { equals: name, mode: "insensitive" } } })) return { updated: false as const, error: `Đã có chủ đề "${name}".` };
  const vector = await embedOrDefer(name, description);
  if (vector && !input.force) {
    const similarTo = await sameMeaning(input.groupId, vector, tag.id);
    if (similarTo) return { updated: false as const, similarTo };
  }
  // The night review's verdicts were for the old wording.
  await prisma.$transaction([
    prisma.groupVideoTag.deleteMany({ where: { tagId: tag.id, source: "AI" } }),
    prisma.groupTag.update({ where: { id: tag.id }, data: { name, description, matchedAt: vector ? new Date() : null } }),
  ]);
  if (vector) await sortNow(tag.id);
  return { updated: true as const };
}

export async function deleteGroupTag(input: { groupId: string; tagId: string }) {
  await authorize(input.groupId, true);
  await prisma.groupTag.deleteMany({ where: { id: input.tagId, groupId: input.groupId } });
  return { deleted: true };
}

/**
 * The owner puts a video in a tag or takes it out. The choice is kept through later re-sorts, and the tag
 * learns from it: its vector moves toward the videos put in and away from the ones taken out.
 */
export async function setVideoTag(input: { groupId: string; tagId: string; videoId: string; on: boolean }) {
  const { channelIds } = await authorize(input.groupId, true);
  const [tag, video] = await Promise.all([
    prisma.groupTag.findFirst({ where: { id: input.tagId, groupId: input.groupId }, select: { id: true } }),
    prisma.channelVideo.findFirst({ where: { id: input.videoId, channelId: { in: channelIds } }, select: { id: true } }),
  ]);
  if (!tag || !video) throw new Error("Không tìm thấy chủ đề hoặc video.");
  const state = input.on ? "MATCH" : "REJECTED";
  await prisma.groupVideoTag.upsert({
    where: { tagId_videoId: { tagId: tag.id, videoId: video.id } },
    create: { tagId: tag.id, videoId: video.id, score: 0, state, source: "MANUAL" },
    update: { state, source: "MANUAL" },
  });
  await sortNow(tag.id);
  return { ok: true };
}

/** Night of a verdict, as a Vietnam-time date: the review runs 1:00-6:00 UTC+7. */
const AI_DAY = Prisma.sql`to_char(g."updatedAt" + interval '7 hours', 'YYYY-MM-DD')`;
const AI_CHANGES_SHOWN = 500;

/** The night review's changes are for admins only, in any group. */
async function authorizeAdmin(groupId: string) {
  const session = await getServerSession(authOptions);
  if (!getSessionUserId(session)) throw new Error("Vui lòng đăng nhập.");
  if (!isAdminSession(session)) throw new Error("Không có quyền");
  if (!await prisma.compareGroup.findUnique({ where: { id: groupId }, select: { id: true } })) throw new Error("Không tìm thấy nhóm.");
}

/** What the night review changed in the group's topics, one night at a time (the latest by default). Admins only. */
export async function listAiChanges(input: { groupId: string; day?: string }) {
  await authorizeAdmin(input.groupId);
  const days = await prisma.$queryRaw<{ day: string; count: number }[]>`
    SELECT ${AI_DAY} AS "day", COUNT(*)::int AS "count"
    FROM "group_video_tags" g JOIN "group_tags" t ON t."id" = g."tagId"
    WHERE t."groupId" = ${input.groupId} AND g."source" = 'AI' AND g."aiChanged"
    GROUP BY 1 ORDER BY 1 DESC`;
  const day = days.find(item => item.day === input.day)?.day ?? days[0]?.day;
  const rows = day ? await prisma.$queryRaw<{ tagId: string; tagName: string; videoId: string; title: string; thumbnail: string | null; channelTitle: string; state: string }[]>`
    SELECT g."tagId", t."name" AS "tagName", v."id" AS "videoId", v."title", v."thumbnail", c."title" AS "channelTitle", g."state"
    FROM "group_video_tags" g
    JOIN "group_tags" t ON t."id" = g."tagId"
    JOIN "channel_videos" v ON v."id" = g."videoId"
    JOIN "channels" c ON c."id" = v."channelId"
    WHERE t."groupId" = ${input.groupId} AND g."source" = 'AI' AND g."aiChanged" AND ${AI_DAY} = ${day}
    ORDER BY t."name", g."state", v."viewCount" DESC
    LIMIT ${AI_CHANGES_SHOWN}` : [];
  return {
    days,
    day: day ?? null,
    changes: rows.map(row => ({
      tagId: row.tagId,
      tagName: row.tagName,
      videoId: row.videoId,
      title: row.title,
      thumbnail: row.thumbnail,
      channelTitle: row.channelTitle,
      added: row.state === "MATCH",
    })),
  };
}

/**
 * Puts night-review changes back the way the daytime sorting had them: the given pairs, or every change of
 * one night. The undo is a person's choice, so it is kept as MANUAL, and the review never reads the video again.
 * Admins only.
 */
export async function undoAiChanges(input: { groupId: string; pairs?: { tagId: string; videoId: string }[]; day?: string }) {
  await authorizeAdmin(input.groupId);
  const pairs = (input.pairs ?? []).slice(0, 1000);
  if (!pairs.length && !input.day) return { undone: 0 };
  const which = pairs.length
    ? Prisma.sql`(g."tagId", g."videoId") IN (SELECT * FROM unnest(${pairs.map(pair => String(pair.tagId))}::text[], ${pairs.map(pair => String(pair.videoId))}::text[]))`
    : Prisma.sql`${AI_DAY} = ${String(input.day)}`;
  const undone = await prisma.$queryRaw<{ tagId: string }[]>`
    UPDATE "group_video_tags" g
    SET "state" = CASE WHEN g."state" = 'MATCH' THEN 'REJECTED' ELSE 'MATCH' END, "source" = 'MANUAL', "aiChanged" = false, "updatedAt" = now()
    FROM "group_tags" t
    WHERE t."id" = g."tagId" AND t."groupId" = ${input.groupId} AND g."source" = 'AI' AND g."aiChanged" AND ${which}
    RETURNING g."tagId"`;
  // Owner picks move the topic's vector: sort each touched topic again.
  for (const tagId of new Set(undone.map(row => row.tagId))) await sortNow(tagId);
  return { undone: undone.length };
}
