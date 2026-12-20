
import prisma from "@/lib/prisma";
import { MAX_IMPORT_LINKS, queueChannelImports } from "@/lib/channelImport";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { enqueueUpdates, getUpdateProgress } from "@/lib/updateQueue";
import { getSessionUserId, requireGroupAccess } from "@/lib/groupAccess";
import type { Prisma } from "@prisma/client";

const ADMIN_CHANNELS_PAGE_SIZE = 25;

function isTechnicalErrorMessage(message: string) {
  const patterns = [
    "__TURBOPACK__",
    "Invalid `",
    "Unknown argument",
    "PrismaClient",
    "invocation in",
    ".next\\",
    ".next/",
  ];

  return message.length > 240 || patterns.some((pattern) => message.includes(pattern));
}

function getErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof Error)) return fallback;

  const message = error.message.trim();
  if (!message || isTechnicalErrorMessage(message)) return fallback;

  return message;
}

type ChannelForAdmin = {
  id: string;
  channel_id: string;
  channel_url: string;
  title: string;
  logo_url: string | null;
  subscriberCount: number;
  videoCount: number;
  viewCount: bigint;
  views30Days: bigint;
  createdAt: Date;
  updatedAt: Date;
  youtubeUpdatedAt: Date | null;
  vidiqUpdatedAt: Date | null;
  lastUpdateAttemptAt: Date | null;
  lastUpdateStatus: string | null;
  _count?: {
    groups: number;
  };
};

async function checkAdmin() {
  const session = await getServerSession(authOptions);
  if (!session || (session.user as { role?: string } | undefined)?.role !== "ADMIN") {
    throw new Error("Không có quyền truy cập");
  }
}

async function checkGroupEditor(groupId: string) {
  const session = await getServerSession(authOptions);
  const userId = getSessionUserId(session);
  if (!userId) throw new Error("Không có quyền");

  await requireGroupAccess(groupId, userId, ["OWNER", "EDITOR"]);
}

function serializeAdminChannel(channel: ChannelForAdmin) {
  return {
    id: channel.id,
    channel_id: channel.channel_id,
    channel_url: channel.channel_url,
    title: channel.title,
    logo_url: channel.logo_url,
    subscriberCount: channel.subscriberCount,
    videoCount: channel.videoCount,
    viewCount: Number(channel.viewCount),
    views30Days: Number(channel.views30Days),
    groupsCount: channel._count?.groups ?? 0,
    createdAt: channel.createdAt.toISOString(),
    updatedAt: channel.updatedAt.toISOString(),
    youtubeUpdatedAt: channel.youtubeUpdatedAt?.toISOString() ?? null,
    vidiqUpdatedAt: channel.vidiqUpdatedAt?.toISOString() ?? null,
    lastUpdateAttemptAt: channel.lastUpdateAttemptAt?.toISOString() ?? null,
    lastUpdateStatus: channel.lastUpdateStatus,
  };
}

/** Links to add to a group; the worker adds them one by one, also after the page is closed. */
export async function addChannelsToGroup(groupId: string, links: string[]) {
  await checkGroupEditor(groupId);
  return queueChannelImports(groupId, links.slice(0, MAX_IMPORT_LINKS).map(String));
}

/** Forgets the links that could not be added. */
export async function dismissImportProblems(groupId: string) {
  await checkGroupEditor(groupId);
  await prisma.channelImport.deleteMany({ where: { groupId, status: { not: "WAITING" } } });
}

type AdminChannelsCursor = {
  updatedAt: string;
  id: string;
};

export async function getAdminChannels(options?: { cursor?: AdminChannelsCursor | null; search?: string }) {
  await checkAdmin();

  const search = options?.search?.trim();
  const cursorDate = options?.cursor ? new Date(options.cursor.updatedAt) : null;
  const searchWhere: Prisma.ChannelWhereInput = search
    ? {
        OR: [
          { title: { contains: search, mode: "insensitive" } },
          { channel_url: { contains: search, mode: "insensitive" } },
          { channel_id: { contains: search, mode: "insensitive" } },
        ],
      }
    : {};
  const cursorWhere: Prisma.ChannelWhereInput =
    cursorDate && !Number.isNaN(cursorDate.getTime())
      ? {
          OR: [
            { updatedAt: { lt: cursorDate } },
            {
              updatedAt: cursorDate,
              id: { lt: options?.cursor?.id },
            },
          ],
        }
      : {};
  const where: Prisma.ChannelWhereInput = {
    AND: [searchWhere, cursorWhere],
  };

  const [total, channels] = await Promise.all([
    prisma.channel.count({ where: searchWhere }),
    prisma.channel.findMany({
      where,
      take: ADMIN_CHANNELS_PAGE_SIZE + 1,
      include: {
        _count: {
          select: { groups: true },
        },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    }),
  ]);

  const hasMore = channels.length > ADMIN_CHANNELS_PAGE_SIZE;
  const items = channels.slice(0, ADMIN_CHANNELS_PAGE_SIZE);
  const lastItem = items.at(-1);

  return {
    items: items.map(serializeAdminChannel),
    total,
    hasMore,
    nextCursor:
      hasMore && lastItem
        ? {
            updatedAt: lastItem.updatedAt.toISOString(),
            id: lastItem.id,
          }
        : null,
  };
}

export async function updateAdminChannel(channelId: string) {
  await checkAdmin();
  const channel = await prisma.channel.findUniqueOrThrow({ where: { id: channelId }, include: { _count: { select: { groups: true } } } });
  await enqueueUpdates("MANUAL", [channelId]);
  return { channel: serializeAdminChannel(channel), skipped: false, warning: undefined, queued: true };
}

export async function updateAllAdminChannels() {
  await checkAdmin();
  return enqueueUpdates("MANUAL");
}

export async function getAdminUpdateProgress() {
  await checkAdmin();
  return getUpdateProgress();
}

export async function deleteAdminChannel(channelId: string) {
  await checkAdmin();

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    include: {
      groups: {
        select: { groupId: true },
      },
    },
  });

  if (!channel) {
    throw new Error("Không tìm thấy kênh trong hệ thống");
  }

  await prisma.channel.delete({
    where: { id: channelId },
  });

  revalidatePath("/admin");
  revalidatePath("/dashboard");
  for (const link of channel.groups) {
    revalidatePath(`/group/${link.groupId}`);
  }

  return { success: true };
}

/**
 * Remove a channel from a comparison group.
 */
export async function removeChannelFromGroup(channelId: string, groupId: string) {
  await checkGroupEditor(groupId);

  try {
    await prisma.groupChannel.delete({
      where: {
        groupId_channelId: {
          groupId,
          channelId,
        },
      },
    });

    revalidatePath(`/group/${groupId}`);
    return { success: true };
  } catch (error: unknown) {
    console.error("Error in removeChannelFromGroup:", error);
    throw new Error(getErrorMessage(error, "Không thể xóa kênh khỏi nhóm"));
  }
}
