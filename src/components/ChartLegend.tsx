import { CHANNEL_COLORS } from "@/lib/groupTheme";

/**
 * Channel legend rendered below a chart instead of inside it, so a large group's
 * long list can never squeeze the plot or spill over neighbouring content.
 */
export default function ChartLegend({ channels }: { channels: { id: string; title: string }[] }) {
  if (channels.length === 0) return null;
  return (
    <ul
      aria-label="Chú thích kênh"
      className="mt-3 flex max-h-40 flex-wrap justify-center gap-x-4 gap-y-1.5 overflow-y-auto px-1 text-xs text-[#475467]"
    >
      {channels.map((channel, index) => (
        <li key={channel.id} className="flex min-w-0 max-w-full items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: CHANNEL_COLORS[index % CHANNEL_COLORS.length] }}
          />
          <span className="truncate">{channel.title}</span>
        </li>
      ))}
    </ul>
  );
}
