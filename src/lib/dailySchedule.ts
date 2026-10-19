// Fixed UTC+7, independent of the host timezone.
export function dueUpdateDay(now = new Date()): string | null {
  const local = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  if (local.getUTCHours() < 3) return null;
  return local.toISOString().slice(0, 10);
}
