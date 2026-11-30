import { useId } from "react";

/**
 * Channel Compare mark: a play triangle built from three bars, i.e. YouTube video
 * plus channel comparison. `inverted` draws the white tile for purple backgrounds.
 * Keep in sync with src/app/icon.svg.
 */
export default function BrandMark({ className = "h-9 w-9", inverted = false }: { className?: string; inverted?: boolean }) {
  const clipId = useId();
  const tile = inverted ? "#FFFFFF" : "#7357FF";
  const bars = inverted ? "#7357FF" : "#FFFFFF";
  return (
    <svg viewBox="0 0 32 32" className={`shrink-0 ${className}`} role="img" aria-label="Channel Compare">
      <defs>
        <clipPath id={clipId}>
          <path d="M10.2 6.6 Q9 5.9 9 7.3 V24.7 Q9 26.1 10.2 25.4 L24.6 16.9 Q25.8 16 24.6 15.1 Z" />
        </clipPath>
      </defs>
      <rect width="32" height="32" rx="8" fill={tile} />
      <g clipPath={`url(#${clipId})`} fill={bars}>
        <rect x="9" y="4" width="4.2" height="24" />
        <rect x="14.6" y="4" width="4.2" height="24" />
        <rect x="20.2" y="4" width="5.8" height="24" />
      </g>
    </svg>
  );
}
