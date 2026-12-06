"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { isAdminSession } from "@/lib/groupAccess";
import {
  BACKFILL_ID, RUN_UNTIL_STOPPED, backfillActive, backfillProgress, getBackfillSettings, inBackfillWindow, vietnamHour,
} from "@/lib/topics/thumbnailBackfill";

// Measured with qwen3.5:9b on an RTX 3060: one video per call, thumbnail and transcript excerpt included.
const SECONDS_PER_VIDEO = 2;

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!isAdminSession(session)) throw new Error("Không có quyền");
}

export async function getTopicBackfillStatus() {
  await requireAdmin();
  const settings = await getBackfillSettings();
  const [progress, heartbeat] = await Promise.all([
    backfillProgress(),
    prisma.apiCooldown.findUnique({ where: { key: "worker-heartbeat" } }),
  ]);
  const now = new Date();
  const remaining = Math.max(0, progress.target - progress.done - progress.failed);
  const hoursNeeded = remaining * SECONDS_PER_VIDEO / 3600;
  const windowHours = settings.startHour === settings.endHour ? 24 : (settings.endHour - settings.startHour + 24) % 24;
  return {
    enabled: settings.enabled,
    startHour: settings.startHour,
    endHour: settings.endHour,
    // Started with the Start button (runs until Stop), as opposed to the nightly window.
    manual: Boolean(settings.forceUntil && settings.forceUntil > now),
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
export async function updateTopicBackfill(input: Partial<{ enabled: boolean; startHour: number; endHour: number }>) {
  await requireAdmin();
  const data: Record<string, number | boolean> = {};
  if (input.enabled !== undefined) data.enabled = Boolean(input.enabled);
  if (input.startHour !== undefined) data.startHour = hour(input.startHour);
  if (input.endHour !== undefined) data.endHour = hour(input.endHour);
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

/** Starts tagging now, outside the night window too; it keeps going until Stop. */
export async function startTopicBackfill() {
  await requireAdmin();
  await prisma.topicBackfill.upsert({
    where: { id: BACKFILL_ID }, create: { id: BACKFILL_ID, forceUntil: RUN_UNTIL_STOPPED }, update: { forceUntil: RUN_UNTIL_STOPPED },
  });
  await prisma.topicBackfillLog.create({ data: { level: "INFO", message: "Bắt đầu theo yêu cầu, chạy tới khi bấm Dừng." } });
  return getTopicBackfillStatus();
}
