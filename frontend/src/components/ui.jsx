import { bandFor } from "../density.js";

export const primaryButton =
  "h-11 rounded-xl bg-ink px-5 text-sm font-semibold text-white transition hover:bg-[#1e2630] active:scale-[0.985] disabled:opacity-60";

export function Brand() {
  return (
    <a href="#" className="flex items-center gap-2.5 rounded-xl" aria-label="CrowdFinder by Gen2, home">
      <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" className="shrink-0">
        <rect width="32" height="32" rx="10" fill="#11161c" />
        <circle cx="16" cy="16" r="3" fill="#10b981" />
        <g fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round">
          <path d="M20.200 11.800a6 6 0 0 1 0 8.400M11.800 20.200a6 6 0 0 1 0-8.400" />
          <path d="M23 9a10 10 0 0 1 0 14M9 23a10 10 0 0 1 0-14" opacity=".55" />
        </g>
      </svg>
      <span>
        <span className="block text-[17px] leading-tight font-bold tracking-tight">CrowdFinder</span>
        <span className="block text-[11px] leading-tight font-semibold text-muted">by Gen2</span>
      </span>
    </a>
  );
}

export function StatusBadge({ score }) {
  const band = bandFor(score);
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
      style={{ background: band.soft, color: band.ink }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: band.color }} />
      {band.status}
    </span>
  );
}

export function Meter({ score, className = "h-1.5", faded = false }) {
  return (
    <div className={`w-full overflow-hidden rounded-full bg-track ${className}`} aria-hidden="true">
      {score !== null && (
        <div
          className="h-full rounded-full transition-[width] duration-500"
          style={{ width: `${score}%`, background: bandFor(score).color, opacity: faded ? 0.6 : 1 }}
        />
      )}
    </div>
  );
}
