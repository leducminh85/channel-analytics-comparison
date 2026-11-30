"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { BarChart3, Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { CHANNEL_COLORS } from "@/lib/groupTheme";
import ChartLegend from "@/components/ChartLegend";
import { useHiddenChannels } from "@/lib/useHiddenChannels";

interface MonthlyStat {
  month: string;
  views_gained: number;
}

interface ChannelWithStats {
  id: string;
  title: string;
  monthlyStats: MonthlyStat[];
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

function formatMonthLabel(monthStr: string): string {
  // input: YYYY-MM -> output: MM/YYYY
  const [y, m] = monthStr.split("-");
  return `${m}/${y}`;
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
      <p className="mb-2 text-xs font-bold text-[#667085]">Tháng {label}</p>
      <div className="space-y-1.5">
        {payload.map((entry, index) => (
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

export default function MonthlyViewsChart({
  channels,
  groupId,
}: {
  channels: ChannelWithStats[];
  groupId: string;
}) {
  const [chartVisible, setChartVisible] = useState(true);
  const { hidden, toggle, showAll } = useHiddenChannels(groupId, "monthly");

  if (channels.length === 0) return null;

  // Group views by month and channel
  const monthlyDataMap: Record<string, Record<string, number>> = {};
  const allMonthsSet = new Set<string>();

  channels.forEach((channel) => {
    (channel.monthlyStats || []).forEach((stat) => {
      const monthKey = stat.month;
      allMonthsSet.add(monthKey);
      if (!monthlyDataMap[monthKey]) monthlyDataMap[monthKey] = {};
      monthlyDataMap[monthKey][channel.id] = Math.max(0, stat.views_gained);
    });
  });

  // Sort months ascending for chart (oldest to newest)
  const sortedMonths = Array.from(allMonthsSet).sort((a, b) => a.localeCompare(b));

  const chartData = sortedMonths.map((month) => ({
    month: formatMonthLabel(month),
    ...monthlyDataMap[month],
  }));

  return (
    <div className="rounded-2xl border border-[#E5EAF4] bg-white p-5 shadow-[0_2px_8px_rgba(32,38,58,0.03)] mt-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-[#20263A]">
          <BarChart3 className="h-4 w-4 text-[#7357FF]" />
          Biểu đồ Views theo tháng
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
            <BarChart
              data={chartData}
              margin={{ top: 5, right: 15, left: 0, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F4FF" vertical={false} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 12, fill: "#8A94A6" }}
                tickLine={false}
                axisLine={{ stroke: "#E5EAF4" }}
              />
              <YAxis
                tick={{ fontSize: 12, fill: "#8A94A6" }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(value) => formatNumber(value)}
                width={52}
              />
              <Tooltip content={<CustomTooltip />} />
              {channels.map((ch, index) => (
                <Bar
                  key={ch.id}
                  dataKey={ch.id}
                  hide={hidden.has(ch.id)}
                  name={ch.title}
                  fill={CHANNEL_COLORS[index % CHANNEL_COLORS.length]}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={48}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {chartVisible && <ChartLegend channels={channels} hidden={hidden} onToggle={toggle} onShowAll={showAll} />}
    </div>
  );
}
