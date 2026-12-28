import { bandFor } from "../density.js";
import { Meter, StatusBadge } from "./ui.jsx";

/** The answer first: how busy, what to do about it, then where that sits from 0 to 100. */
export default function ScoreScale({ score, live, checkedAt }) {
  const band = bandFor(score);
  const rounded = Math.round(score);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge score={score} />
        <span className="text-xs text-muted">
          {live ? `Live, checked at ${checkedAt}` : "Estimate, not live"}
        </span>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <p className="text-lg leading-snug font-semibold">
          {live ? band.advice : `Places like this are usually ${band.status.toLowerCase()}.`}
        </p>
        <p className="shrink-0 font-mono leading-none font-semibold">
          <span className="text-3xl">{rounded}</span>
          <span className="text-sm text-muted">/100</span>
        </p>
      </div>
      <div
        role="meter"
        aria-label="How busy"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={rounded}
        aria-valuetext={`${rounded} out of 100, ${band.status}`}
        className="mt-3"
      >
        <Meter score={score} className="h-2.5" />
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-muted" aria-hidden="true">
        <span>Quiet</span>
        <span>Packed</span>
      </div>
    </div>
  );
}
