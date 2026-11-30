import { CHANNEL_COLORS } from "@/lib/groupTheme";

/**
 * Channel legend rendered below a chart instead of inside it, so a large group's
 * long list can never squeeze the plot or spill over neighbouring content.
 * Clicking a channel hides or shows its series; colours stay tied to list order.
 */
export default function ChartLegend({
  channels,
  hidden,
  onToggle,
  onShowAll,
}: {
  channels: { id: string; title: string }[];
  hidden: Set<string>;
  onToggle: (id: string) => void;
  onShowAll: () => void;
}) {
  if (channels.length === 0) return null;
  const hiddenCount = channels.filter(channel => hidden.has(channel.id)).length;
  return (
    <div className="mt-3">
      <ul
        aria-label="Chú thích kênh, bấm để ẩn hoặc hiện"
        className="flex max-h-40 flex-wrap justify-center gap-x-1 gap-y-0.5 overflow-y-auto overscroll-contain px-1 text-xs"
      >
        {channels.map((channel, index) => {
          const off = hidden.has(channel.id);
          return (
            <li key={channel.id} className="min-w-0 max-w-full">
              <button
                type="button"
                onClick={() => onToggle(channel.id)}
                aria-pressed={!off}
                title={off ? `Hiện ${channel.title}` : `Ẩn ${channel.title}`}
                className={`flex min-w-0 max-w-full items-center gap-1.5 rounded-lg px-2 py-1 transition-colors hover:bg-[#F1F4FF] ${
                  off ? "text-[#98A2B3] line-through decoration-[#98A2B3]" : "text-[#475467]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full border"
                  style={off
                    ? { backgroundColor: "transparent", borderColor: "#98A2B3" }
                    : { backgroundColor: CHANNEL_COLORS[index % CHANNEL_COLORS.length], borderColor: "transparent" }}
                />
                <span className="truncate">{channel.title}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {hiddenCount > 0 && (
        <p className="mt-2 text-center text-xs text-[#667085]">
          Đang ẩn {hiddenCount}/{channels.length} kênh ·{" "}
          <button type="button" onClick={onShowAll} className="font-semibold text-[#7357FF] hover:underline">
            Hiện tất cả
          </button>
        </p>
      )}
    </div>
  );
}
