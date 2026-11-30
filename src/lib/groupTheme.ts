import * as LucideIcons from "lucide-react";
import { GitCompareArrows, type LucideIcon } from "lucide-react";
import { AVAILABLE_ICONS, ICON_COLORS } from "./iconMap";

export interface GroupVisualPalette {
  name: string;
  gradient: string;
  bgPastel: string;
  borderPastel: string;
  textAccent: string;
  ringAccent: string;
  badgeBg: string;
  badgeText: string;
}

export const CHANNEL_COLORS = [
  "#7357FF", // Vibrant Purple
  "#2563EB", // Bright Blue
  "#059669", // Emerald
  "#EA580C", // Vibrant Orange
  "#E11D48", // Rose
  "#0284C7", // Sky Blue
  "#D97706", // Amber
  "#9333EA", // Violet
  "#0D9488", // Teal
  "#DB2777", // Pink
  "#16A34A", // Green
  "#4F46E5", // Indigo
];

// 8 bright, distinct palettes for groups
export const DISTINCT_PALETTES: GroupVisualPalette[] = [
  {
    name: "purple",
    gradient: "from-[#7357FF] to-[#906BFF]",
    bgPastel: "bg-[#EEE9FF]",
    borderPastel: "border-[#D7CCFF]",
    textAccent: "text-[#7357FF]",
    ringAccent: "ring-[#7357FF]/30",
    badgeBg: "bg-[#EEE9FF]",
    badgeText: "text-[#7357FF]",
  },
  {
    name: "blue",
    gradient: "from-[#2563EB] to-[#38BDF8]",
    bgPastel: "bg-[#E0F2FE]",
    borderPastel: "border-[#BAE6FD]",
    textAccent: "text-[#0284C7]",
    ringAccent: "ring-[#0284C7]/30",
    badgeBg: "bg-[#E0F2FE]",
    badgeText: "text-[#0369A1]",
  },
  {
    name: "teal",
    gradient: "from-[#0D9488] to-[#14B8A6]",
    bgPastel: "bg-[#CCFBF1]",
    borderPastel: "border-[#99F6E4]",
    textAccent: "text-[#0F766E]",
    ringAccent: "ring-[#0D9488]/30",
    badgeBg: "bg-[#CCFBF1]",
    badgeText: "text-[#0F766E]",
  },
  {
    name: "rose",
    gradient: "from-[#E11D48] to-[#FB7185]",
    bgPastel: "bg-[#FFE4E6]",
    borderPastel: "border-[#FECDD3]",
    textAccent: "text-[#BE123C]",
    ringAccent: "ring-[#E11D48]/30",
    badgeBg: "bg-[#FFE4E6]",
    badgeText: "text-[#BE123C]",
  },
  {
    name: "orange",
    gradient: "from-[#EA580C] to-[#F97316]",
    bgPastel: "bg-[#FFEDD5]",
    borderPastel: "border-[#FED7AA]",
    textAccent: "text-[#C2410C]",
    ringAccent: "ring-[#EA580C]/30",
    badgeBg: "bg-[#FFEDD5]",
    badgeText: "text-[#C2410C]",
  },
  {
    name: "amber",
    gradient: "from-[#D97706] to-[#FBBF24]",
    bgPastel: "bg-[#FEF3C7]",
    borderPastel: "border-[#FDE68A]",
    textAccent: "text-[#B45309]",
    ringAccent: "ring-[#D97706]/30",
    badgeBg: "bg-[#FEF3C7]",
    badgeText: "text-[#92400E]",
  },
  {
    name: "emerald",
    gradient: "from-[#059669] to-[#34D399]",
    bgPastel: "bg-[#D1FAE5]",
    borderPastel: "border-[#A7F3D0]",
    textAccent: "text-[#047857]",
    ringAccent: "ring-[#059669]/30",
    badgeBg: "bg-[#D1FAE5]",
    badgeText: "text-[#065F46]",
  },
  {
    name: "fuchsia",
    gradient: "from-[#A21CAF] to-[#E879F9]",
    bgPastel: "bg-[#FAE8FF]",
    borderPastel: "border-[#F5D0FE]",
    textAccent: "text-[#86198F]",
    ringAccent: "ring-[#A21CAF]/30",
    badgeBg: "bg-[#FAE8FF]",
    badgeText: "text-[#701A75]",
  },
];

// Simple deterministic hash of a string to an integer
function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/**
 * Returns consistent visual theme (icon, gradient, and pastel colors)
 * for a group across Sidebar, Dashboard cards, and Group detail page header.
 */
export function getGroupVisual(group: { id: string; icon?: string | null; name?: string }) {
  const hash = hashString(group.id);
  const paletteIndex = hash % DISTINCT_PALETTES.length;
  const palette = DISTINCT_PALETTES[paletteIndex];

  // Resolve Icon
  let IconComponent: LucideIcon = GitCompareArrows;
  if (group.icon && group.icon in LucideIcons) {
    IconComponent = (LucideIcons[group.icon as keyof typeof LucideIcons] as LucideIcon) || GitCompareArrows;
  } else {
    // If no icon chosen, deterministically pick an icon from available icons
    const defaultIconName = AVAILABLE_ICONS[hash % AVAILABLE_ICONS.length];
    IconComponent = (LucideIcons[defaultIconName as keyof typeof LucideIcons] as LucideIcon) || GitCompareArrows;
  }

  // If group has specific icon with ICON_COLORS gradient, prefer that, else fallback to palette gradient
  const gradient = group.icon && ICON_COLORS[group.icon]
    ? ICON_COLORS[group.icon]
    : palette.gradient;

  return {
    Icon: IconComponent,
    palette,
    gradient,
  };
}
