import type { Prisma } from "@prisma/client";
import { getVidiqStats } from "./vidiq";

export async function persistVidiqStats(
  db: Pick<Prisma.TransactionClient, "dailyStat" | "monthlyStat">,
  channelId: string,
  vidiqData: Awaited<ReturnType<typeof getVidiqStats>>
) {
  for (const stat of vidiqData.dailyStats) {
    await db.dailyStat.upsert({
      where: {
        channelId_date_str: {
          channelId,
          date_str: String(stat.date_str),
        },
      },
      update: {
        views: stat.views,
        views_change: stat.views_change,
        subscribers: stat.subscribers,
        subscribers_change: stat.subscribers_change,
      },
      create: {
        channelId,
        date_str: String(stat.date_str),
        views: stat.views,
        views_change: stat.views_change,
        subscribers: stat.subscribers,
        subscribers_change: stat.subscribers_change,
      },
    });
  }

  for (const monthlyStat of vidiqData.monthlyStats) {
    await db.monthlyStat.upsert({
      where: {
        channelId_month: {
          channelId,
          month: monthlyStat.month,
        },
      },
      update: {
        views_gained: monthlyStat.views_gained,
        total_views: monthlyStat.total_views_at_end,
        subscribers: monthlyStat.subscribers,
        subscribers_change: monthlyStat.subscribers_change,
      },
      create: {
        channelId,
        month: monthlyStat.month,
        views_gained: monthlyStat.views_gained,
        total_views: monthlyStat.total_views_at_end,
        subscribers: monthlyStat.subscribers,
        subscribers_change: monthlyStat.subscribers_change,
      },
    });
  }
}

