"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { getGroupAccess, getSessionUserId, isAdminSession } from "@/lib/groupAccess";

export type ChannelSetup = {
  id: string;
  title: string;
  /** waiting: in line; videos: reading the video list; stats: waiting for the growth numbers; retry: a step failed and will run again. */
  step: "waiting" | "videos" | "stats" | "retry";
  videos: number;
};

/** Channels of a group whose first data is still on its way. Regular daily updates are not listed. */
export async function getChannelSetup(groupId: string): Promise<ChannelSetup[]> {
  const session = await getServerSession(authOptions);
  const userId = getSessionUserId(session);
  if (!userId) throw new Error("Vui lòng đăng nhập.");
  if (!(await getGroupAccess(groupId, userId)) && !isAdminSession(session)) throw new Error("Không có quyền truy cập nhóm.");
  const channels = await prisma.channel.findMany({
    where: {
      groups: { some: { groupId } },
      OR: [{ vidiqUpdatedAt: null }, { videoSync: null }, { videoSync: { completedAt: null } }],
    },
    select: { id: true, title: true, videoSync: { select: { completedAt: true } } },
    orderBy: { createdAt: "asc" },
  });
  if (!channels.length) return [];
  const tasks = await prisma.updateTask.findMany({
    where: { channelId: { in: channels.map(channel => channel.id) }, status: "QUEUED" },
    select: { channelId: true, processed: true, attempts: true },
    orderBy: { priority: "desc" },
  });
  return channels.flatMap(channel => {
    const task = tasks.find(item => item.channelId === channel.id);
    if (!task) return [];
    const step = task.attempts > 1 ? "retry" : channel.videoSync?.completedAt ? "stats" : task.processed ? "videos" : "waiting";
    return [{ id: channel.id, title: channel.title, step, videos: task.processed }];
  });
}
