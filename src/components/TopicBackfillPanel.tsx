"use client";

import { useEffect, useRef, useState } from "react";
import { Check, FileText, Loader2, Play, Square, Tags } from "lucide-react";
import SelectMenu from "@/components/SelectMenu";
import { Bone } from "@/components/Skeleton";
import { getTopicBackfillLogs, getTopicBackfillStatus, startTopicBackfill, stopTopicBackfill, updateTopicBackfill } from "@/app/actions/topicBackfillActions";

type Status = Awaited<ReturnType<typeof getTopicBackfillStatus>>;
type LogRow = Awaited<ReturnType<typeof getTopicBackfillLogs>>[number];
type Settings = Parameters<typeof updateTopicBackfill>[0];

const HOURS = Array.from({ length: 24 }, (_, hour) => [String(hour), `${String(hour).padStart(2, "0")}:00`] as const);
const fmt = (value: number) => value.toLocaleString("vi-VN");
const vnTime = (iso: string, withDate = false) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit", day: "2-digit", month: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso)).map(part => [part.type, part.value]));
  return withDate ? `${parts.day}/${parts.month} ${parts.hour}:${parts.minute}:${parts.second}` : `${parts.hour}:${parts.minute}`;
};

/** Admin control for tagging every video: Start / Stop by hand, or a nightly window. */
export default function TopicBackfillPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const savedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await getTopicBackfillStatus();
        if (!disposed) { setStatus(next); setFailed(false); }
      } catch { if (!disposed) setFailed(true); }
      if (!disposed) timer = setTimeout(poll, 10000);
    }
    void poll();
    return () => { disposed = true; clearTimeout(timer); clearTimeout(savedTimer.current); };
  }, []);

  async function run(action: () => Promise<Status>) {
    setSaving(true);
    try {
      setStatus(await action());
      setFailed(false);
      setSaved(true);
      clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSaved(false), 2000);
    } catch { setFailed(true); }
    setSaving(false);
  }
  const save = (settings: Settings) => run(() => updateTopicBackfill(settings));

  const percent = status?.target ? Math.min(100, Math.round((status.done / status.target) * 100)) : 0;
  const state = !status ? null
    : status.remaining === 0 ? { text: "Đã xong", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" }
      : status.active ? { text: "Đang chạy", tone: "bg-indigo-50 text-indigo-700 ring-indigo-200" }
        : status.enabled ? { text: `Chờ tới ${HOURS[status.startHour][1]}`, tone: "bg-amber-50 text-amber-700 ring-amber-200" }
          : { text: "Đang tắt", tone: "bg-slate-100 text-slate-600 ring-slate-200" };

  return (
    <section aria-labelledby="backfill-title" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-4 border-b border-slate-100 bg-slate-50/50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 id="backfill-title" className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Tags className="h-5 w-5 text-indigo-600" /> Gắn tag video
            {state && (
              <span aria-live="polite" className={`ml-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${state.tone}`}>
                {status?.active && status.remaining > 0 && <Loader2 size={12} className="animate-spin" />}
                {state.text}
              </span>
            )}
          </h2>
        </div>
        {status && (
          <label className="flex shrink-0 cursor-pointer items-center gap-3 text-sm font-medium text-slate-700">
            Tự chạy mỗi đêm
            <button
              type="button" role="switch" aria-checked={status.enabled} disabled={saving}
              onClick={() => save({ enabled: !status.enabled })}
              className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-60 ${status.enabled ? "bg-indigo-600" : "bg-slate-300"}`}
            >
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${status.enabled ? "left-[22px]" : "left-0.5"}`} />
            </button>
          </label>
        )}
      </div>

      {!status ? (
        failed ? <p role="status" className="p-4 text-sm text-slate-500">Không tải được trạng thái. Đang thử lại…</p> : <PanelSkeleton />
      ) : (
        <div className="space-y-5 p-4">
          <div>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Đã gắn tag" value={`${fmt(status.done)} / ${fmt(status.target)}`} hint={`${percent}%`} />
              <Stat label="Còn lại" value={fmt(status.remaining)} hint="video" />
              <Stat label="Ước tính" value={status.remaining === 0 ? "—" : status.hoursNeeded < 1 ? "< 1 giờ" : `~${Math.ceil(status.hoursNeeded)} giờ`} hint="chạy liên tục" />
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Tiến độ gắn tag">
              <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${percent}%` }} />
            </div>
          </div>

          <div>
            <Field label="Khung giờ chạy mỗi đêm (giờ VN)">
              <div className="flex items-center gap-2">
                <SelectMenu size="md" label="Giờ bắt đầu" value={String(status.startHour)} options={HOURS} onChange={value => save({ startHour: Number(value) })} className="w-[100px]" />
                <span aria-hidden="true" className="text-slate-400">→</span>
                <SelectMenu size="md" label="Giờ kết thúc" value={String(status.endHour)} options={HOURS} onChange={value => save({ endHour: Number(value) })} className="w-[100px]" />
              </div>
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            <button type="button" disabled={saving || status.active || status.remaining === 0} onClick={() => run(startTopicBackfill)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
              <Play size={14} /> Start
            </button>
            <button type="button" disabled={saving || (!status.active && !status.manual)} onClick={() => run(stopTopicBackfill)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
              <Square size={14} /> Stop
            </button>
            <button
              type="button" aria-expanded={logOpen} onClick={() => setLogOpen(open => !open)}
              className={`inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-sm font-semibold transition-colors ${logOpen ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
            >
              <FileText size={14} /> {logOpen ? "Ẩn log" : "Xem log"}
            </button>
            <span className="ml-auto text-xs text-slate-500" aria-live="polite">
              {saving ? "Đang lưu…" : saved ? <span className="inline-flex items-center gap-1 text-emerald-600"><Check size={12} /> Đã lưu</span>
                : !status.workerOnline ? <span className="text-amber-700">Worker chưa kết nối</span>
                  : status.lastBatchAt ? `Lượt gần nhất ${vnTime(status.lastBatchAt)}` : "Chưa chạy lượt nào"}
            </span>
          </div>

          {logOpen && <BackfillLog />}
        </div>
      )}
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-slate-50 px-3 py-2.5">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-0.5 truncate text-lg font-bold text-slate-900">{value}</p>
      <p className="truncate text-xs text-slate-500">{hint || " "}</p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <span className="mb-1.5 block text-xs font-medium text-slate-500">{label}</span>
      {children}
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div className="space-y-5 p-4" aria-busy="true" aria-label="Đang tải">
      <div className="grid grid-cols-3 gap-3">
        {[0, 1, 2].map(card => (
          <div key={card} className="space-y-2 rounded-xl bg-slate-50 px-3 py-2.5">
            <Bone className="h-3 w-16" /><Bone className="h-5 w-24" /><Bone className="h-3 w-10" />
          </div>
        ))}
      </div>
      <Bone className="h-2 w-full rounded-full" />
      <div className="flex gap-2"><Bone className="h-10 w-[100px] rounded-xl" /><Bone className="h-10 w-[100px] rounded-xl" /></div>
      <div className="flex gap-2 border-t border-slate-100 pt-4"><Bone className="h-10 w-24 rounded-xl" /><Bone className="h-10 w-24 rounded-xl" /><Bone className="h-10 w-28 rounded-xl" /></div>
    </div>
  );
}

/** Latest activity of the tagging worker, refreshed while open. */
function BackfillLog() {
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const [errorsOnly, setErrorsOnly] = useState(false);

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await getTopicBackfillLogs({ errorsOnly, limit: 150 });
        if (!disposed) setRows(next);
      } catch { /* keep the last rows */ }
      if (!disposed) timer = setTimeout(poll, 5000);
    }
    void poll();
    return () => { disposed = true; clearTimeout(timer); };
  }, [errorsOnly]);

  return (
    <div className="rounded-xl border border-slate-200">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
        <p className="text-sm font-semibold text-slate-800">Log gắn tag</p>
        <div role="tablist" aria-label="Lọc log" className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-medium">
          {([[false, "Tất cả"], [true, "Chỉ lỗi"]] as const).map(([value, label]) => (
            <button key={label} type="button" role="tab" aria-selected={errorsOnly === value} onClick={() => { setRows(null); setErrorsOnly(value); }}
              className={`rounded-md px-2.5 py-1 ${errorsOnly === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <ol className="max-h-96 divide-y divide-slate-100 overflow-y-auto overscroll-contain text-sm">
        {rows === null && Array.from({ length: 6 }, (_, row) => (
          <li key={row} className="flex gap-3 px-3 py-2" aria-hidden="true">
            <Bone className="h-3 w-24 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1.5"><Bone className={`h-3.5 ${["w-3/4", "w-1/2", "w-2/3"][row % 3]}`} /><Bone className="h-3 w-1/3" /></div>
          </li>
        ))}
        {rows?.length === 0 && <li className="px-3 py-4 text-slate-500">{errorsOnly ? "Không có lỗi nào." : "Chưa có hoạt động nào."}</li>}
        {rows?.map(row => (
          <li key={row.id} className="flex gap-3 px-3 py-2">
            <time className="w-28 shrink-0 pt-0.5 font-mono text-xs text-slate-400" dateTime={row.createdAt}>{vnTime(row.createdAt, true)}</time>
            <div className="min-w-0 flex-1">
              <p className={row.level === "ERROR" ? "font-medium text-red-600" : "text-slate-700"}>
                {row.level === "ERROR" && <span className="mr-1.5 rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-bold uppercase">Lỗi</span>}
                {row.message}
                {row.channel && <span className="text-slate-500"> · {row.channel}</span>}
              </p>
              {row.title && (
                <p className="truncate text-xs text-slate-500">
                  {row.videoId ? <a href={`https://youtu.be/${row.videoId}`} target="_blank" rel="noreferrer" className="hover:text-indigo-600 hover:underline">{row.title}</a> : row.title}
                </p>
              )}
              {row.tags && <p className="mt-0.5 text-xs text-indigo-700">{row.tags}</p>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
