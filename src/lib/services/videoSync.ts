import { enqueueUpdates } from "../updateQueue";
export const SYNC_LEASE_MS = 120000;
export const ACTIVE_SYNC_STATUSES = ["RUNNING", "QUEUED", "RETRY"];
export async function scheduleVideoSync(channelId: string) {
  const result = await enqueueUpdates("VIDEO", [channelId], undefined, true);
  return { started: true, jobId: result.jobId };
}
