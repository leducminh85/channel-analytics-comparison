"use client";
import { useEffect, useState } from "react";
import { getAdminUpdateProgress } from "@/app/actions/channelActions";

type Progress = Awaited<ReturnType<typeof getAdminUpdateProgress>>;
export default function UpdateQueueStatus() {
  const [progress, setProgress] = useState<Progress>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await getAdminUpdateProgress();
        if (!disposed) { setProgress(next); setError(false); }
      } catch { if (!disposed) setError(true); }
      if (!disposed) timer = setTimeout(poll, 5000);
    }
    void poll();
    return () => { disposed = true; clearTimeout(timer); };
  }, []);
  if (error) return <p role="status" className="mb-4 text-sm text-amber-700">Không tải được tiến độ cập nhật. Đang thử lại.</p>;
  if (!progress) return null;
  const active = progress.status === "QUEUED" || progress.status === "RUNNING";
  return <section aria-live="polite" className="mb-4 rounded-xl border border-slate-200 bg-white p-4 text-sm">
    <p className="font-semibold">Cập nhật dữ liệu: {active ? "Đang xử lý" : progress.status === "PARTIAL" ? "Hoàn tất một phần" : "Hoàn tất"}</p>
    <p>{progress.completed}/{progress.total} kênh hoàn tất · {progress.pending} đang chờ · {progress.failed} lỗi</p>
    {active && !progress.workerOnline && <p className="text-amber-700">Worker chưa kết nối. Yêu cầu và tiến độ đã được lưu, sẽ tiếp tục khi worker hoạt động.</p>}
    {active && progress.nextRetryAt && <p>Chờ lượt tiếp theo: {new Date(progress.nextRetryAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} (giờ Việt Nam)</p>}
    {progress.errors.map(item => <p key={item.channelId} className="mt-1 text-amber-700">{item.message}</p>)}
  </section>;
}
