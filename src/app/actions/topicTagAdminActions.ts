"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { isAdminSession } from "@/lib/groupAccess";
import { MIN_VIDEO_DURATION_SECONDS } from "@/lib/services/youtubeVideos";
import { TOPIC_CATEGORIES, TOPIC_TAGS } from "@/lib/topics/taxonomy";
import { getBackfillSettings } from "@/lib/topics/thumbnailBackfill";
import { topicTagLabeler } from "@/lib/topics/tagOverrides";

const MAX_ATTEMPTS = 3;
const PAGE_SIZE = 50;

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!isAdminSession(session)) throw new Error("Không có quyền");
}

const TAG_CATEGORY = new Map(Object.entries(TOPIC_TAGS).flatMap(([category, tags]) => tags.map(tag => [tag.key, category] as const)));

function cleanTag(tag: unknown) {
  const value = String(tag ?? "").trim().slice(0, 80);
  if (!value) throw new Error("Thiếu tag.");
  return value;
}

export type TagLibraryEntry = { tag: string; label: string; defaultLabel: string; hint: string; videos: number; deleted: boolean; renamed: boolean };

/** Every tag with its video count; tags left over from older tag lists are listed under "Khác". */
export async function getTagLibrary() {
  await requireAdmin();
  const [counts, overrides] = await Promise.all([
    prisma.$queryRaw<{ tag: string; videos: number }[]>`
      SELECT "tag", COUNT(DISTINCT "videoId")::int AS "videos" FROM "video_topic_tags" GROUP BY "tag"`,
    prisma.topicTagOverride.findMany(),
  ]);
  const videos = new Map(counts.map(row => [row.tag, row.videos]));
  const override = new Map(overrides.map(row => [row.tag, row]));
  const categories = TOPIC_CATEGORIES.map(category => ({
    key: category.key as string,
    label: category.label,
    tags: TOPIC_TAGS[category.key].map(tag => ({
      tag: tag.key,
      label: override.get(tag.key)?.label ?? tag.label,
      defaultLabel: tag.label,
      hint: tag.hint,
      videos: videos.get(tag.key) ?? 0,
      deleted: override.get(tag.key)?.deleted ?? false,
      renamed: Boolean(override.get(tag.key)?.label),
    })).sort((a, b) => b.videos - a.videos),
  }));
  const legacy = counts.filter(row => !TAG_CATEGORY.has(row.tag)).map(row => ({
    tag: row.tag, label: override.get(row.tag)?.label ?? row.tag, defaultLabel: row.tag, hint: "Tag cũ, không còn trong danh sách gắn tự động.",
    videos: row.videos, deleted: false, renamed: Boolean(override.get(row.tag)?.label),
  })).sort((a, b) => b.videos - a.videos);
  if (legacy.length) categories.push({ key: "OTHER", label: "Khác", tags: legacy });
  return categories;
}

/** Renames a tag everywhere it is shown; an empty name goes back to the built-in one. */
export async function renameTopicTag(input: { tag: string; label: string }) {
  await requireAdmin();
  const tag = cleanTag(input.tag);
  const label = String(input.label ?? "").trim().slice(0, 60) || null;
  await prisma.topicTagOverride.upsert({ where: { tag }, create: { tag, label }, update: { label } });
  return getTagLibrary();
}

/** Removes the tag from every video; the AI is no longer offered it. */
export async function deleteTopicTag(input: { tag: string }) {
  await requireAdmin();
  const tag = cleanTag(input.tag);
  const [removed] = await prisma.$transaction([
    prisma.videoTopicTag.deleteMany({ where: { tag } }),
    prisma.topicTagOverride.upsert({ where: { tag }, create: { tag, deleted: true }, update: { deleted: true } }),
  ]);
  return { removed: removed.count, library: await getTagLibrary() };
}

/** Lets the AI use a deleted tag again (videos it was removed from are not re-tagged). */
export async function restoreTopicTag(input: { tag: string }) {
  await requireAdmin();
  const tag = cleanTag(input.tag);
  await prisma.topicTagOverride.updateMany({ where: { tag }, data: { deleted: false } });
  return getTagLibrary();
}

/** Moves every video from one tag to another of the same kind, then deletes the first. */
export async function mergeTopicTag(input: { tag: string; into: string }) {
  await requireAdmin();
  const from = cleanTag(input.tag);
  const into = cleanTag(input.into);
  const category = TAG_CATEGORY.get(into);
  if (from === into || !category) throw new Error("Tag đích không hợp lệ.");
  if (TAG_CATEGORY.has(from) && TAG_CATEGORY.get(from) !== category) throw new Error("Chỉ gộp được các tag cùng nhóm.");
  const target = await prisma.topicTagOverride.findUnique({ where: { tag: into } });
  if (target?.deleted) throw new Error("Tag đích đã bị xoá.");
  const [moved] = await prisma.$transaction([
    prisma.$executeRaw`
      INSERT INTO "video_topic_tags" ("videoId", "category", "tag")
      SELECT DISTINCT "videoId", ${category}, ${into} FROM "video_topic_tags" WHERE "tag" = ${from}
      ON CONFLICT DO NOTHING`,
    prisma.videoTopicTag.deleteMany({ where: { tag: from } }),
    prisma.topicTagOverride.upsert({ where: { tag: from }, create: { tag: from, deleted: true }, update: { deleted: true } }),
  ]);
  return { moved, library: await getTagLibrary() };
}

export type ChannelTagCoverage = {
  id: string; title: string; logo_url: string | null;
  total: number; tagged: number; withTags: number; failed: number; untagged: number;
  target: number; targetDone: number; distinctTags: number; lastTaggedAt: string | null;
};

/** Per channel: how many long videos are tagged, how many are left, and the night run's top-N progress. */
export async function getChannelTagCoverage() {
  await requireAdmin();
  const { perChannel } = await getBackfillSettings();
  const rows = await prisma.$queryRaw<(Omit<ChannelTagCoverage, "untagged" | "lastTaggedAt"> & { lastTaggedAt: Date | null })[]>`
    SELECT c."id", c."title", c."logo_url",
      COUNT(v."id")::int AS "total",
      COUNT(v."id") FILTER (WHERE v."topicAnalyzedAt" IS NOT NULL)::int AS "tagged",
      COUNT(v."id") FILTER (WHERE v."topicAnalyzedAt" IS NOT NULL AND EXISTS (SELECT 1 FROM "video_topic_tags" t WHERE t."videoId" = v."id"))::int AS "withTags",
      COUNT(v."id") FILTER (WHERE v."topicAnalyzedAt" IS NULL AND v."topicStatus" = 'ERROR' AND v."topicAttempts" >= ${MAX_ATTEMPTS})::int AS "failed",
      COUNT(v."id") FILTER (WHERE v."rk" <= ${perChannel})::int AS "target",
      COUNT(v."id") FILTER (WHERE v."rk" <= ${perChannel} AND v."topicAnalyzedAt" IS NOT NULL)::int AS "targetDone",
      (SELECT COUNT(DISTINCT t."tag")::int FROM "video_topic_tags" t JOIN "channel_videos" x ON x."id" = t."videoId" WHERE x."channelId" = c."id" AND x."topicAnalyzedAt" IS NOT NULL) AS "distinctTags",
      MAX(v."topicAnalyzedAt") AS "lastTaggedAt"
    FROM "channels" c
    LEFT JOIN (
      SELECT v.*, row_number() OVER (PARTITION BY v."channelId" ORDER BY v."viewCount" DESC, v."id") AS "rk"
      FROM "channel_videos" v WHERE v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS}
    ) v ON v."channelId" = c."id"
    GROUP BY c."id"`;
  return {
    perChannel,
    channels: rows.map(row => ({
      ...row,
      untagged: row.total - row.tagged,
      lastTaggedAt: row.lastTaggedAt?.toISOString() ?? null,
    })) as ChannelTagCoverage[],
  };
}

export type ChannelTagVideoFilter = "all" | "tagged" | "untagged";

/** A channel's long videos by views, with their tags and tagging state. */
export async function getChannelTagVideos(input: { channelId: string; filter?: ChannelTagVideoFilter; page?: number }) {
  await requireAdmin();
  const channelId = String(input.channelId);
  const filter = input.filter === "tagged" || input.filter === "untagged" ? input.filter : "all";
  const page = Math.max(0, Math.floor(Number(input.page) || 0));
  const rows = await prisma.$queryRaw<{
    id: string; title: string; thumbnail: string | null; viewCount: bigint; publishedAt: Date | null; rk: bigint;
    topicStatus: string; topicSource: string | null; topicAnalyzedAt: Date | null; topicError: string | null;
  }[]>`
    SELECT * FROM (
      SELECT v."id", v."title", v."thumbnail", v."viewCount", v."publishedAt", v."topicStatus", v."topicSource",
        v."topicAnalyzedAt", v."topicError",
        row_number() OVER (ORDER BY v."viewCount" DESC, v."id") AS "rk"
      FROM "channel_videos" v WHERE v."channelId" = ${channelId} AND v."durationSeconds" > ${MIN_VIDEO_DURATION_SECONDS}
    ) r
    WHERE ${filter} = 'all' OR (${filter} = 'tagged' AND r."topicAnalyzedAt" IS NOT NULL) OR (${filter} = 'untagged' AND r."topicAnalyzedAt" IS NULL)
    ORDER BY r."rk"
    OFFSET ${page * PAGE_SIZE} LIMIT ${PAGE_SIZE + 1}`;
  const tags = await prisma.videoTopicTag.findMany({ where: { videoId: { in: rows.map(row => row.id) } }, select: { videoId: true, category: true, tag: true } });
  const label = await topicTagLabeler();
  const byVideo = new Map<string, { tag: string; label: string; category: string }[]>();
  for (const tag of tags) byVideo.set(tag.videoId, [...(byVideo.get(tag.videoId) ?? []), { tag: tag.tag, label: label(tag.tag), category: tag.category }]);
  const order = new Map(TOPIC_CATEGORIES.map((category, index) => [category.key as string, index]));
  return {
    hasMore: rows.length > PAGE_SIZE,
    videos: rows.slice(0, PAGE_SIZE).map(row => ({
      id: row.id,
      title: row.title,
      thumbnail: row.thumbnail,
      viewCount: row.viewCount.toString(),
      publishedAt: row.publishedAt?.toISOString() ?? null,
      rank: Number(row.rk),
      status: row.topicAnalyzedAt ? "TAGGED" : row.topicStatus === "ERROR" ? "ERROR" : "PENDING",
      source: row.topicAnalyzedAt ? row.topicSource : null,
      error: row.topicAnalyzedAt ? null : row.topicError,
      // Videos waiting to be re-tagged still hold their old tags; only finished ones show theirs.
      tags: (row.topicAnalyzedAt ? byVideo.get(row.id) ?? [] : []).sort((a, b) => (order.get(a.category) ?? 9) - (order.get(b.category) ?? 9)),
    })),
  };
}

const TAG_PAGE_SIZE = 30;

/** Every video holding a tag, most viewed first, with its channel and its other tags. */
export async function getTopicTagVideos(input: { tag: string; page?: number }) {
  await requireAdmin();
  const tag = cleanTag(input.tag);
  const page = Math.max(0, Math.floor(Number(input.page) || 0));
  const where = { durationSeconds: { gt: MIN_VIDEO_DURATION_SECONDS }, topicTags: { some: { tag } } };
  const [total, rows, label] = await Promise.all([
    prisma.channelVideo.count({ where }),
    prisma.channelVideo.findMany({
      where,
      orderBy: [{ viewCount: "desc" }, { id: "desc" }],
      skip: page * TAG_PAGE_SIZE,
      take: TAG_PAGE_SIZE + 1,
      select: {
        id: true, title: true, thumbnail: true, viewCount: true, publishedAt: true, topicSource: true, topicAnalyzedAt: true,
        channel: { select: { id: true, title: true, logo_url: true } },
        topicTags: { select: { category: true, tag: true } },
      },
    }),
    topicTagLabeler(),
  ]);
  const order = new Map(TOPIC_CATEGORIES.map((category, index) => [category.key as string, index]));
  return {
    total,
    hasMore: rows.length > TAG_PAGE_SIZE,
    videos: rows.slice(0, TAG_PAGE_SIZE).map(row => ({
      id: row.id,
      title: row.title,
      thumbnail: row.thumbnail,
      viewCount: row.viewCount.toString(),
      publishedAt: row.publishedAt?.toISOString() ?? null,
      // Videos waiting to be re-tagged keep their old tags until the night run reaches them.
      waiting: !row.topicAnalyzedAt,
      source: row.topicAnalyzedAt ? row.topicSource : null,
      channel: row.channel,
      tags: row.topicTags
        .map(item => ({ tag: item.tag, category: item.category, label: label(item.tag) }))
        .sort((a, b) => (order.get(a.category) ?? 9) - (order.get(b.category) ?? 9)),
    })),
  };
}
