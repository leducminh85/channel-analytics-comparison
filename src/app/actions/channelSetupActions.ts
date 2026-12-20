"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { linkLabel } from "@/lib/channelImport";
import { canEditGroup, getGroupAccess, getSessionUserId, isAdminSession } from "@/lib/groupAccess";

export type AddProgress = {
  /** Links not handled yet, as shown on screen. */
  waiting: string[];
  /** Links of the current batch already handled, and all of them. */
  handled: number;
  total: number;
  /** Links that could not be added. `retry`: worth fixing and trying again. Only for people who can add channels. */
  problems: { url: string; label: string; message: string; retry: boolean }[];
  /** Channels in the group whose first data is still on its way. `retrying`: a step failed and will run again later. */
  loading: { id: string; step: string; retrying: boolean }[];
};

/** What is still going on after channels were added to a group. Regular daily updates are not listed. */
export async function getAddProgress(groupId: string): Promise<AddProgress> {
  const session = await getServerSession(authOptions);
  const userId = getSessionUserId(session);
  if (!userId) throw new Error("Vui lòng đăng nhập.");
  const role = await getGroupAccess(groupId, userId);
  if (!role && !isAdminSession(session)) throw new Error("Không có quyền truy cập nhóm.");
  const [imports, channels] = await Promise.all([
    prisma.channelImport.findMany({ where: { groupId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    prisma.channel.findMany({
      where: {
        groups: { some: { groupId } },
        OR: [{ vidiqUpdatedAt: null }, { videoSync: null }, { videoSync: { completedAt: null } }],
      },
      select: { id: true, videoSync: { select: { completedAt: true } } },
    }),
  ]);
  const tasks = channels.length ? await prisma.updateTask.findMany({
    where: { channelId: { in: channels.map(channel => channel.id) }, status: "QUEUED" },
    select: { channelId: true, attempts: true },
    orderBy: { priority: "desc" },
  }) : [];
  const waiting = imports.filter(item => item.status === "WAITING");
  return {
    waiting: waiting.map(item => linkLabel(item.url)),
    handled: imports.length - waiting.length,
    total: imports.length,
    problems: canEditGroup(role) ? imports.filter(item => item.status === "FAILED" || item.status === "EXISTS").map(item => ({
      url: item.url, label: linkLabel(item.url), message: item.message ?? "không thêm được", retry: item.status === "FAILED",
    })) : [],
    loading: channels.flatMap(channel => {
      const task = tasks.find(item => item.channelId === channel.id);
      return task ? [{ id: channel.id, step: channel.videoSync?.completedAt ? "stats" : "videos", retrying: task.attempts > 1 }] : [];
    }),
  };
}
