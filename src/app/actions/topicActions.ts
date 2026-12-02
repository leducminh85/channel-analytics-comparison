"use server";

import { getServerSession } from "next-auth";
import { Prisma } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { getSessionUserId, requireGroupAccess } from "@/lib/groupAccess";
import { MIN_VIDEO_DURATION_SECONDS } from "@/lib/services/youtubeVideos";
import { publicationRange } from "@/lib/videoFilters";
import { topicTagLabeler } from "@/lib/topics/tagOverrides";
import { TOPIC_ACTIVE_STATUSES, pendingTopicWhere } from "@/lib/topics/topicProcessor";

export type TopicRangeInput = { months?: number; startDate?: string; endDate?: string };

async function authorizeGroup(groupId: string, write = false) {
  const session = await getServerSession(authOptions);
  const userId = getSessionUserId(session);
  if (!userId) throw new Error("Vui lòng đăng nhập.");
  if ((session?.user as { role?: string })?.role !== "ADMIN") {
    await requireGroupAccess(groupId, userId, write ? ["OWNER", "EDITOR"] : ["OWNER", "EDITOR", "VIEWER"]);
  }
  const links = await prisma.groupChannel.findMany({ where: { groupId }, select: { channelId: true } });
  return links.map(link => link.channelId);
}

function scopeChannels(groupChannelIds: string[], channelId?: string) {
  if (!channelId) return groupChannelIds;
  if (!groupChannelIds.includes(channelId)) throw new Error("Kênh không thuộc nhóm này.");
  return [channelId];
}

function resolveRange(input: TopicRangeInput) {
  if (input.startDate || input.endDate) {
    const range = publicationRange(input.startDate, input.endDate);
    return { from: range.gte ?? null, to: range.lt ?? null };
  }
  const months = Math.floor(Number(input.months) || 0);
  if (months <= 0) return { from: null, to: null };
  const from = new Date();
  from.setMonth(from.getMonth() - Math.min(months, 120));
  return { from, to: null };
}

function rangeSql(range: { from: Date | null; to: Date | null }) {
  return Prisma.sql`${range.from ? Prisma.sql`AND v."publishedAt" >= ${range.from}` : Prisma.empty}
    ${range.to ? Prisma.sql`AND v."publishedAt" < ${range.to}` : Prisma.empty}`;
}

export async function getTopicOverview(input: TopicRangeInput & { groupId: string; channelId?: string }) {
  const channelIds = scopeChannels(await authorizeGroup(input.groupId), input.channelId);
  const range = resolveRange(input);
  const where = rangeSql(range);

  const [tagRows, channelRows, channels, tasks, pending, pulse] = await Promise.all([
    // All tag kinds (location, people/relationship, conflict) are ranked together as plain tags.
    prisma.$queryRaw<{ tag: string; videos: number; views: string }[]>`
      SELECT t."tag", COUNT(DISTINCT v."id")::int AS "videos", COALESCE(SUM(v."viewCount"), 0)::text AS "views"
      FROM (SELECT DISTINCT "videoId", "tag" FROM "video_topic_tags") t
      JOIN "channel_videos" v ON v."id" = t."videoId"
      WHERE v."channelId" = ANY(${channelIds}) AND v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS} ${where}
      GROUP BY 1`,
    prisma.$queryRaw<{ channelId: string; total: number; analyzed: number; sample: number; analyzedViews: string; totalViews: string }[]>`
      SELECT v."channelId", COUNT(*)::int AS "total",
        COUNT(*) FILTER (WHERE v."topicStatus" IN ('DONE', 'NO_CAPTION'))::int AS "analyzed",
        -- Hand-tagged sample videos (topicSource SAMPLE) stay PENDING so a real AI run replaces them.
        COUNT(*) FILTER (WHERE v."topicStatus" = 'PENDING' AND v."topicSource" = 'SAMPLE')::int AS "sample",
        COALESCE(SUM(v."viewCount") FILTER (WHERE v."topicStatus" IN ('DONE', 'NO_CAPTION')), 0)::text AS "analyzedViews",
        COALESCE(SUM(v."viewCount"), 0)::text AS "totalViews"
      FROM "channel_videos" v
      WHERE v."channelId" = ANY(${channelIds}) AND v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS} ${where}
      GROUP BY 1`,
    prisma.channel.findMany({ where: { id: { in: channelIds } }, select: { id: true, title: true, logo_url: true } }),
    prisma.topicTask.findMany({ where: { channelId: { in: channelIds } } }),
    prisma.channelVideo.groupBy({ by: ["channelId"], where: pendingTopicWhere({ in: channelIds }), _count: { _all: true } }),
    prisma.apiCooldown.findUnique({ where: { key: "worker-heartbeat" } }),
  ]);

  const stats = new Map(channelRows.map(row => [row.channelId, row]));
  const taskMap = new Map(tasks.map(task => [task.channelId, task]));
  const pendingMap = new Map(pending.map(row => [row.channelId, row._count._all]));

  const label = await topicTagLabeler();
  const tags = tagRows
    .map(row => ({ tag: row.tag, label: label(row.tag), videos: row.videos, views: Number(row.views) }))
    .sort((a, b) => b.views - a.views || b.videos - a.videos);

  const channelSummaries = channels.map(channel => {
    const row = stats.get(channel.id);
    const task = taskMap.get(channel.id);
    return {
      ...channel,
      totalVideos: row?.total ?? 0,
      analyzedVideos: row?.analyzed ?? 0,
      sampleVideos: row?.sample ?? 0,
      analyzedViews: Number(row?.analyzedViews ?? 0),
      totalViews: Number(row?.totalViews ?? 0),
      pendingAll: pendingMap.get(channel.id) ?? 0,
      task: task ? { status: task.status, error: task.error, processed: task.processed, availableAt: task.availableAt.toISOString() } : null,
    };
  }).sort((a, b) => b.analyzedViews - a.analyzedViews);

  return {
    range: { from: range.from?.toISOString() ?? null, to: range.to?.toISOString() ?? null },
    workerOnline: Boolean(pulse && pulse.until.getTime() > Date.now()),
    channels: channelSummaries,
    totals: {
      totalVideos: channelSummaries.reduce((sum, c) => sum + c.totalVideos, 0),
      analyzedVideos: channelSummaries.reduce((sum, c) => sum + c.analyzedVideos, 0),
      sampleVideos: channelSummaries.reduce((sum, c) => sum + c.sampleVideos, 0),
      analyzedViews: channelSummaries.reduce((sum, c) => sum + c.analyzedViews, 0),
      pendingAll: channelSummaries.reduce((sum, c) => sum + c.pendingAll, 0),
      running: channelSummaries.some(c => c.task && TOPIC_ACTIVE_STATUSES.includes(c.task.status)),
    },
    tags,
  };
}

export async function listTopicVideos(input: TopicRangeInput & { groupId: string; channelId?: string; tag: string; limit?: number }) {
  const channelIds = scopeChannels(await authorizeGroup(input.groupId), input.channelId);
  const range = resolveRange(input);
  const videos = await prisma.channelVideo.findMany({
    where: {
      channelId: { in: channelIds },
      durationSeconds: { gt: MIN_VIDEO_DURATION_SECONDS },
      topicTags: { some: { tag: String(input.tag).slice(0, 80) } },
      ...((range.from || range.to) ? { publishedAt: { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } } : {}),
    },
    orderBy: [{ viewCount: "desc" }, { id: "desc" }],
    take: Math.min(30, Math.max(1, Math.floor(Number(input.limit) || 8))),
    select: {
      id: true, title: true, thumbnail: true, viewCount: true, publishedAt: true, topicSource: true,
      channel: { select: { id: true, title: true } },
      topicTags: { select: { category: true, tag: true } },
    },
  });
  const label = await topicTagLabeler();
  return videos.map(video => ({
    ...video,
    viewCount: video.viewCount.toString(),
    publishedAt: video.publishedAt?.toISOString() ?? null,
    topicTags: [...new Set(video.topicTags.map(tag => tag.tag))].map(tag => ({ tag, label: label(tag) })),
  }));
}

export async function startTopicAnalysis(input: { groupId: string; channelId?: string }) {
  const channelIds = scopeChannels(await authorizeGroup(input.groupId, true), input.channelId);
  if (!channelIds.length) throw new Error("Nhóm chưa có kênh nào.");
  const now = new Date();
  await prisma.$transaction([
    // Give previously failed videos a fresh set of attempts.
    prisma.channelVideo.updateMany({ where: { channelId: { in: channelIds }, topicStatus: "ERROR" }, data: { topicAttempts: 0 } }),
    ...channelIds.map(channelId => prisma.topicTask.upsert({
      where: { channelId },
      create: { channelId, status: "QUEUED", requestedAt: now, availableAt: now },
      update: { status: "QUEUED", availableAt: now, error: null, processed: 0, completedAt: null },
    })),
  ]);
  return { queued: channelIds.length };
}

export async function pauseTopicAnalysis(input: { groupId: string; channelId?: string }) {
  const channelIds = scopeChannels(await authorizeGroup(input.groupId, true), input.channelId);
  const result = await prisma.topicTask.updateMany({
    where: { channelId: { in: channelIds }, status: { in: TOPIC_ACTIVE_STATUSES } },
    data: { status: "PAUSED" },
  });
  return { paused: result.count };
}
