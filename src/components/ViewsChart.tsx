"use client";

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Eye, EyeOff, TrendingUp } from "lucide-react";
import { useState } from "react";
import { CHANNEL_COLORS } from "@/lib/groupTheme";
import ChartLegend from "@/components/ChartLegend";
import { useHiddenChannels } from "@/lib/useHiddenChannels";

interface DailyStat {
  date_str: string;
  views: number;
  views_change: number;
  subscribers: number;
  subscribers_change: number;
}

interface ChannelWithStats {
  id: string;
  title: string;
  dailyStats: DailyStat[];
}

interface TooltipEntry {
  color?: string;
  name?: string;
  value?: number | string;
}

function formatNumber(num: number): string {
  if (num >= 1_000_000_000) return (num / 1_000_000_000).toFixed(1) + "B";
  if (num >= 1_000_000) return (num / 1_000_000).toFixed(1) + "M";
  if (num >= 1_000) return (num / 1_000).toFixed(1) + "K";
  return num.toLocaleString("vi-VN");
}

function formatDate(dateStr: string): string {
  try {
    const timestamp = Number(dateStr);
    if (!isNaN(timestamp)) {
      const date = new Date(timestamp * 1000);
      return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [year, month, day] = dateStr.split("-").map(Number);
      const date = new Date(Date.UTC(year, month - 1, day));
      return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
    }

    return dateStr;
  } catch {
    return dateStr;
  }
}

function getDateKey(dateStr: string): string {
  const timestamp = Number(dateStr);
  if (!isNaN(timestamp)) {
    return new Date(timestamp * 1000).toISOString().slice(0, 10);
  }

  return dateStr;
}

function CustomTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-2xl border border-[#E5EAF4] bg-white p-3.5 shadow-xl">
      <p className="mb-2 text-xs font-bold text-[#667085]">{formatDate(String(label ?? ""))}</p>
      <div className="space-y-1.5">
        {payload.filter((entry) => entry.value != null).map((entry, index) => (
          <div key={`${entry.name || "series"}-${index}`} className="flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <div
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: entry.color }}
              />
              <span className="truncate text-[#475467] max-w-[140px]">{entry.name}:</span>
            </div>
            <span className="font-mono font-bold text-[#20263A] tabular-nums">
              +{formatNumber(Number(entry.value ?? 0))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ViewsChart({ channels, groupId }: { channels: ChannelWithStats[]; groupId: string }) {
  const [chartVisible, setChartVisible] = useState(true);
  const { hidden, toggle, showAll } = useHiddenChannels(groupId, "daily");

  if (channels.length === 0) return null;

  const hasStats = channels.some((c) => c.dailyStats && c.dailyStats.length > 0);
  if (!hasStats) return null;

  const allDates = new Set<string>();
  channels.forEach((channel) => {
    channel.dailyStats.forEach((stat) => {
      allDates.add(getDateKey(stat.date_str));
    });
  });
  // Snapshots are kept per UTC day; the current one is unfinished and would draw a drop at the end of every line.
  const today = new Date().toISOString().slice(0, 10);
  const sortedDates = Array.from(allDates).filter((date) => date < today).sort();
  const recentDates = sortedDates.slice(-30);

  const chartData = recentDates.map((date) => {
    const entry: Record<string, string | number | null> = {
      date,
      formattedDate: formatDate(date),
    };
    channels.forEach((channel) => {
      const stat = channel.dailyStats.find((s) => getDateKey(s.date_str) === date);
      entry[channel.id] = stat ? Math.max(0, stat.views_change) : null;
    });
    return entry;
  });

  return (
    <div className="rounded-2xl border border-[#E5EAF4] bg-white p-5 shadow-[0_2px_8px_rgba(32,38,58,0.03)]">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-[#20263A]">
          <TrendingUp className="h-4 w-4 text-[#7357FF]" />
          So sánh Views tăng thêm hàng ngày (30 ngày gần nhất)
        </h3>
        <button
          type="button"
          onClick={() => setChartVisible((visible) => !visible)}
          aria-label={chartVisible ? "Ẩn biểu đồ" : "Hiện biểu đồ"}
          className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5EAF4] bg-white text-[#667085] transition-colors hover:border-[#D7CCFF] hover:bg-[#EEE9FF] hover:text-[#7357FF]"
          title={chartVisible ? "Ẩn biểu đồ" : "Hiện biểu đồ"}
        >
          {chartVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>

      {chartVisible && (
        <div className="h-[360px] w-full pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={chartData}
              margin={{ top: 5, right: 15, left: 0, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F4FF" vertical={false} />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 12, fill: "#8A94A6" }}
                tickLine={false}
                axisLine={{ stroke: "#E5EAF4" }}
                tickFormatter={(value) => formatDate(value)}
                interval="preserveStartEnd"
                minTickGap={28}
              />
              <YAxis
                tick={{ fontSize: 12, fill: "#8A94A6" }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(value) => formatNumber(value)}
                width={52}
              />
              <Tooltip content={<CustomTooltip />} />
              {channels.map((channel, index) => (
                <Line
                  key={channel.id}
                  type="monotone"
                  dataKey={channel.id}
                  hide={hidden.has(channel.id)}
                  name={channel.title}
                  stroke={CHANNEL_COLORS[index % CHANNEL_COLORS.length]}
                  strokeWidth={2.2}
                  connectNulls
                  dot={false}
                  activeDot={{ r: 4.5, strokeWidth: 0 }}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      {chartVisible && <ChartLegend channels={channels} hidden={hidden} onToggle={toggle} onShowAll={showAll} />}
    </div>
  );
}
