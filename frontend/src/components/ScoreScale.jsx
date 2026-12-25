import { BANDS, bandFor } from "../density.js";

/** The live answer first: band and score, then where that sits from 0 to 100. */
export default function ScoreScale({ score, status, live }) {
  const band = bandFor(score);
  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-muted">{live ? "Live now" : "Estimate, not live"}</p>
          <p className="text-3xl leading-tight font-semibold" style={{ color: band.ink }}>
            {status}
          </p>
        </div>
        <p className="leading-none">
          <span className="text-5xl font-semibold" style={{ fontStretch: "85%" }}>
            {Math.round(score)}
          </span>
          <span className="text-muted"> / 100</span>
        </p>
      </div>
      <div
        role="meter"
        aria-label="Busyness score"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(score)}
        aria-valuetext={`${Math.round(score)} out of 100, ${status}`}
        className="relative mt-3"
      >
        <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
          {BANDS.map((b) => (
            <span
              key={b.status}
              className="flex-1"
              style={{ background: b.color, opacity: b === band ? 1 : 0.3 }}
            />
          ))}
        </div>
        <span
          aria-hidden="true"
          className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-ink shadow-float transition-[left] duration-500"
          style={{ left: `clamp(8px, ${score}%, calc(100% - 8px))` }}
        />
      </div>
    </div>
  );
}
