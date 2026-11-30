// Date inputs represent publication dates in GMT+7; the end date is inclusive.
export function publicationRange(start?: string, end?: string) {
  function day(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Ngày lọc không hợp lệ.");
    const midnight = new Date(`${value}T00:00:00Z`);
    if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== value) throw new Error("Ngày lọc không hợp lệ.");
    return new Date(midnight.getTime() - 7 * 3600000);
  }
  const from = start ? day(start) : undefined;
  const until = end ? day(end) : undefined;
  if (from && until && from > until) throw new Error("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.");
  return { ...(from ? { gte: from } : {}), ...(until ? { lt: new Date(until.getTime() + 86400000) } : {}) };
}

