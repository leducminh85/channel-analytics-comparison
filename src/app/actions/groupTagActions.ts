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
  const [tagRows, scopeRows, tags] = await Promise.all([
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
  await prisma.groupTag.update({ where: { id: tag.id }, data: { name, description, matchedAt: vector ? new Date() : null } });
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
