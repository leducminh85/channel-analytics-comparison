import prisma from "./prisma";
import { enqueueUpdates } from "./updateQueue";
import { youtubeGet } from "./services/youtubeVideos";

// Adding channels: the page stores the links (queueChannelImports) and the worker adds them one by one
// (runChannelImportLoop). Runs in both, so only relative imports here.

export const MAX_IMPORT_LINKS = 300;

type ChannelItem = {
  id: string;
  snippet: { title: string; thumbnails: Record<string, { url: string }> };
  statistics: { subscriberCount?: string; videoCount?: string; viewCount?: string };
};

/** A link to a YouTube channel by id or @handle, in one fixed spelling; null for anything else. */
export function parseChannelLink(link: string) {
  const match = /^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/(?:channel\/(UC[\w-]{22})|@([\w.-]+))(?:[/?#]|$)/i.exec(link.trim());
  if (!match) return null;
  const [, id, handle] = match;
  return { url: `https://www.youtube.com/${id ? `channel/${id}` : `@${handle}`}`, id, handle };
}

/** How a link is named on screen. */
export function linkLabel(url: string) {
  return url.split("/").pop() || url;
}

/** Stores links for the worker. Results of the group's previous batch are cleared once it is finished. */
export async function queueChannelImports(groupId: string, links: string[]) {
  const urls = new Map<string, string>();
  for (const link of links) {
    const parsed = parseChannelLink(link);
    if (parsed) urls.set(parsed.url.toLowerCase(), parsed.url);
  }
  await prisma.$transaction(async tx => {
    const waiting = await tx.channelImport.count({ where: { groupId, status: "WAITING" } });
    await tx.channelImport.deleteMany({ where: { groupId, ...(waiting ? { url: { in: [...urls.values()] }, status: { not: "WAITING" } } : {}) } });
    // A distinct createdAt per link keeps the order they were typed in.
    const now = Date.now();
    await tx.channelImport.createMany({
      data: [...urls.values()].map((url, index) => ({ groupId, url, createdAt: new Date(now + index) })),
      skipDuplicates: true,
    });
  });
  return urls.size;
}

async function findSavedChannel(link: NonNullable<ReturnType<typeof parseChannelLink>>) {
  if (link.id) return prisma.channel.findUnique({ where: { channel_id: link.id }, select: { id: true } });
  // "endsWith" treats "_" in a handle as any character, so the match is checked again here.
  const ending = `/@${link.handle}`.toLowerCase();
  const found = await prisma.channel.findMany({
    where: { channel_url: { endsWith: ending, mode: "insensitive" } }, select: { id: true, channel_url: true }, take: 20,
  });
  return found.find(channel => channel.channel_url.toLowerCase().endsWith(ending)) ?? null;
}

/** Adds one channel to a group; "EXISTS" when it was already there, null when YouTube has no such channel. */
async function addChannel(url: string, groupId: string): Promise<"ADDED" | "EXISTS" | null> {
  const link = parseChannelLink(url);
  if (!link) return null;
  let channel = await findSavedChannel(link);
  let isNew = false;
  if (!channel) {
    const { items } = await youtubeGet<{ items?: ChannelItem[] }>("channels", {
      part: "snippet,statistics", ...(link.id ? { id: link.id } : { forHandle: `@${link.handle}` }),
    });
    const item = items?.[0];
    if (!item) return null;
    const saved = await prisma.channel.findUnique({ where: { channel_id: item.id }, select: { id: true } });
    isNew = !saved;
    const now = new Date();
    channel = saved ?? await prisma.channel.create({
      data: {
        channel_id: item.id,
        channel_url: url,
        title: item.snippet.title,
        logo_url: item.snippet.thumbnails.high?.url || item.snippet.thumbnails.default?.url || null,
        subscriberCount: Number(item.statistics.subscriberCount) || 0,
        videoCount: Number(item.statistics.videoCount) || 0,
        viewCount: BigInt(item.statistics.viewCount || 0),
        youtubeUpdatedAt: now,
        lastUpdateAttemptAt: now,
      },
      select: { id: true },
    });
  }
  const { count } = await prisma.groupChannel.createMany({ data: [{ groupId, channelId: channel.id }], skipDuplicates: true });
  if (!count) return "EXISTS";
  // A channel whose videos are already saved is kept fresh by the daily update; reading them all again
  // would only slow down the new channels added with it.
  if (!isNew && await prisma.channelVideoSync.count({ where: { channelId: channel.id, completedAt: { not: null } } })) return "ADDED";
  // The video list, and for a new channel the growth numbers too.
  await enqueueUpdates(isNew ? "ADD" : "VIDEO", [channel.id], undefined, !isNew);
  return "ADDED";
}

/** Handles the oldest waiting link; false when there is none. */
export async function importNextChannel() {
  const row = await prisma.channelImport.findFirst({ where: { status: "WAITING" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  if (!row) return false;
  let data: { status: string; message: string | null };
  try {
    const result = await addChannel(row.url, row.groupId);
    data = result === "ADDED" ? { status: "DONE", message: null }
      : result === "EXISTS" ? { status: "EXISTS", message: "đã có trong nhóm" }
      : { status: "FAILED", message: "không tìm thấy" };
  } catch (error) {
    const message = (error as Error).message ?? "";
    console.error("[Import]", row.url, message);
    data = { status: "FAILED", message: /hạn mức/.test(message) ? "YouTube đã hết hạn mức hôm nay" : "chưa kết nối được YouTube" };
  }
  // updateMany: the group, and this row with it, may have been deleted meanwhile.
  await prisma.channelImport.updateMany({ where: { id: row.id }, data });
  return true;
}

export async function runChannelImportLoop(stopping: () => boolean) {
  while (!stopping()) {
    let worked = false;
    try {
      worked = await importNextChannel();
    } catch (error) {
      console.error("[Import] Failed:", (error as Error).message);
    }
    if (!worked) await new Promise(resolve => setTimeout(resolve, 1000));
  }
}
