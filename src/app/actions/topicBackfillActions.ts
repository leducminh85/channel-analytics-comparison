"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { isAdminSession } from "@/lib/groupAccess";
import {
  BACKFILL_GRID_SIZES, BACKFILL_ID, backfillActive, backfillProgress, getBackfillSettings, inBackfillWindow, vietnamHour,
} from "@/lib/topics/thumbnailBackfill";

// Measured with qwen3.5:9b on an RTX 3060, thumbnails included.
const SECONDS_PER_VIDEO: Record<number, number> = { 1: 2.8, 2: 2.1, 4: 1.7 };

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!isAdminSession(session)) throw new Error("Không có quyền");
}

export async function getTopicBackfillStatus() {
  await requireAdmin();
  const settings = await getBackfillSettings();
  const [progress, heartbeat] = await Promise.all([
    backfillProgress(settings.perChannel),
    prisma.apiCooldown.findUnique({ where: { key: "worker-heartbeat" } }),
  ]);
  const now = new Date();
  const remaining = Math.max(0, progress.target - progress.done - progress.failed);
  const hoursNeeded = remaining * (SECONDS_PER_VIDEO[settings.gridSize] ?? 1.8) / 3600;
  const windowHours = settings.startHour === settings.endHour ? 24 : (settings.endHour - settings.startHour + 24) % 24;
  return {
    enabled: settings.enabled,
    startHour: settings.startHour,
    endHour: settings.endHour,
    perChannel: settings.perChannel,
    gridSize: settings.gridSize,
    forceUntil: settings.forceUntil?.toISOString() ?? null,
    lastBatchAt: settings.lastBatchAt?.toISOString() ?? null,
    active: backfillActive(settings, now),
    inWindow: inBackfillWindow(vietnamHour(now), settings.startHour, settings.endHour),
    workerOnline: Boolean(heartbeat && heartbeat.until > now),
    ...progress,
    remaining,
    hoursNeeded,
    nightsNeeded: windowHours ? Math.ceil(hoursNeeded / windowHours) : null,
  };
}

const hour = (value: unknown) => Math.min(23, Math.max(0, Math.floor(Number(value))));

/** Saves only the fields given, so each control in the panel can save on its own. */
export async function updateTopicBackfill(input: Partial<{ enabled: boolean; startHour: number; endHour: number; perChannel: number; gridSize: number }>) {
  await requireAdmin();
  const data: Record<string, number | boolean> = {};
  if (input.enabled !== undefined) data.enabled = Boolean(input.enabled);
  if (input.startHour !== undefined) data.startHour = hour(input.startHour);
  if (input.endHour !== undefined) data.endHour = hour(input.endHour);
  if (input.perChannel !== undefined) data.perChannel = Math.min(500, Math.max(1, Math.floor(Number(input.perChannel) || 50)));
  if (input.gridSize !== undefined) data.gridSize = (BACKFILL_GRID_SIZES as readonly number[]).includes(Number(input.gridSize)) ? Number(input.gridSize) : 1;
  await prisma.topicBackfill.upsert({ where: { id: BACKFILL_ID }, create: { id: BACKFILL_ID, ...data }, update: data });
  return getTopicBackfillStatus();
}

/** Stops the run in progress: turns the nightly run off and ends any manual run. */
export async function stopTopicBackfill() {
  await requireAdmin();
  await prisma.topicBackfill.upsert({
    where: { id: BACKFILL_ID }, create: { id: BACKFILL_ID, enabled: false }, update: { enabled: false, forceUntil: null },
  });
  await prisma.topicBackfillLog.create({ data: { level: "INFO", message: "Đã dừng theo yêu cầu (tắt tự chạy mỗi đêm)." } });
  return getTopicBackfillStatus();
}

export async function getTopicBackfillLogs(input: { errorsOnly?: boolean; limit?: number } = {}) {
  await requireAdmin();
  const rows = await prisma.topicBackfillLog.findMany({
    where: input.errorsOnly ? { level: "ERROR" } : undefined,
    orderBy: { id: "desc" },
    take: Math.min(300, Math.max(1, Math.floor(Number(input.limit) || 100))),
  });
  return rows.map(row => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

/** Run outside the night window for a while (e.g. to check results), or stop such a run. */
export async function runTopicBackfillNow(minutes: number) {
  await requireAdmin();
  const forceUntil = minutes > 0 ? new Date(Date.now() + Math.min(240, minutes) * 60000) : null;
  await prisma.topicBackfill.upsert({ where: { id: BACKFILL_ID }, create: { id: BACKFILL_ID, forceUntil }, update: { forceUntil } });
  return getTopicBackfillStatus();
}
