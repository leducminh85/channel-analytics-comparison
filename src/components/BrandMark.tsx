import { useId } from "react";

/**
 * Channel Compare mark: a play triangle cut into three bars, i.e. YouTube video
 * plus channel comparison. `inverted` draws the white tile for purple backgrounds.
 * Keep in sync with src/app/icon.svg (gaps sit on even units so they stay crisp at 16px).
 */
export default function BrandMark({ className = "h-9 w-9", inverted = false }: { className?: string; inverted?: boolean }) {
  const maskId = useId();
  const tile = inverted ? "#FFFFFF" : "#7357FF";
  const bars = inverted ? "#7357FF" : "#FFFFFF";
  return (
    <svg viewBox="0 0 32 32" className={`shrink-0 ${className}`} role="img" aria-label="Channel Compare">
      <defs>
        <mask id={maskId}>
          <path d="M9 6 V26 L26 16 Z" fill="#fff" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
          <rect x="14" y="0" width="2" height="32" fill="#000" />
          <rect x="20" y="0" width="2" height="32" fill="#000" />
        </mask>
      </defs>
      <rect width="32" height="32" rx="7" fill={tile} />
      <rect width="32" height="32" fill={bars} mask={`url(#${maskId})`} />
    </svg>
  );
}
