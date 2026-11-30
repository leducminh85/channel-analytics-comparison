import type { PrismaClient } from "@prisma/client";

// In-house replacement for VidIQ's breakout score: a video's views divided by the
// median views of the same channel's long videos published around the same time.
export const LONG_VIDEO_MIN_SECONDS = 180;
const DEFAULT_PEERS_PER_SIDE = 10;
const MIN_PEERS = 5;
// Very new videos have not collected their views yet, so they neither get a score
// nor count as a peer for others.
const MIN_AGE_MS = 3 * 86400000;

export interface ScoreInput { id: string; views: number; publishedAt: Date | null }

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function computeBreakoutScores(videos: ScoreInput[], now = new Date(), peersPerSide = DEFAULT_PEERS_PER_SIDE): Map<string, number | null> {
  const scores = new Map<string, number | null>(videos.map(video => [video.id, null]));
  const ready = videos
    .filter(video => video.publishedAt && now.getTime() - video.publishedAt.getTime() >= MIN_AGE_MS && Number.isFinite(video.views) && video.views >= 0)
    .sort((a, b) => a.publishedAt!.getTime() - b.publishedAt!.getTime());

  ready.forEach((video, index) => {
    // Take neighbours in publish order; when one side runs out, borrow from the other.
    let before = Math.min(peersPerSide, index);
    let after = Math.min(peersPerSide, ready.length - 1 - index);
    before = Math.min(index, before + (peersPerSide - after));
    after = Math.min(ready.length - 1 - index, after + (peersPerSide - before));
    const peers = [...ready.slice(index - before, index), ...ready.slice(index + 1, index + 1 + after)].map(peer => peer.views);
    if (peers.length < MIN_PEERS) return;
    const baseline = median(peers);
    if (baseline <= 0) return;
    scores.set(video.id, Math.round((video.views / baseline) * 100) / 100);
  });
  return scores;
}

type Db = Pick<PrismaClient, "channelVideo" | "$executeRaw">;

export async function refreshChannelBreakoutScores(db: Db, channelId: string, now = new Date()) {
  const videos = await db.channelVideo.findMany({
    where: { channelId, durationSeconds: { gt: LONG_VIDEO_MIN_SECONDS } },
    select: { id: true, viewCount: true, publishedAt: true },
  });
  if (!videos.length) return 0;
  const scores = computeBreakoutScores(videos.map(video => ({ id: video.id, views: Number(video.viewCount), publishedAt: video.publishedAt })), now);
  const ids = [...scores.keys()];
  const values = ids.map(id => scores.get(id) ?? null);
  await db.$executeRaw`
    UPDATE channel_videos AS v SET "outlierScore" = s.score, "metricsUpdatedAt" = ${now}
    FROM unnest(${ids}::text[], ${values}::double precision[]) AS s(id, score)
    WHERE v.id = s.id AND v."channelId" = ${channelId}`;
  return ids.length;
}
