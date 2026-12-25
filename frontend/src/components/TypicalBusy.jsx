import { useEffect, useState } from "react";
import { api } from "../api.js";
import { bandFor } from "../density.js";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const CHART_PX = 132;

const clock = (h) => `${h % 12 || 12} ${h % 24 < 12 ? "am" : "pm"}`;
const slotName = (h) => `${clock(h)} to ${clock((h + 2) % 24)}`;

/** Plain-language comparison. Gaps under 5 points are too small to call. */
function compare(live, usual) {
  const gap = Math.round(live) - Math.round(usual);
  if (Math.abs(gap) < 5) return "About as busy as usual";
  const size = Math.abs(gap) >= 15 ? "Much" : "A little";
  return `${size} ${gap > 0 ? "busier" : "quieter"} than usual`;
}

const checks = (n) => `${n} live ${n === 1 ? "check" : "checks"}`;

/** This month against the last three, using only readings the app really took here. */
function MonthCompare({ month, previous, tracked }) {
  if (!month) return null;
  const past = previous.filter((m) => m.average !== null);
  const total = past.reduce((n, m) => n + m.readings, 0);
  const usual = total ? past.reduce((sum, m) => sum + m.average * m.readings, 0) / total : null;

  let summary;
  if (usual === null) {
    const first = previous.at(-1).label.split(" ")[0];
    const last = previous[0].label;
    summary = `No live checks were saved here from ${first} to ${last}, so there is nothing to compare yet. New checks are kept from now on.`;
  } else if (month.average === null) {
    summary = `Earlier months average ${Math.round(usual)}. No live checks here yet this month.`;
  } else {
    const gap = Math.round(month.average) - Math.round(usual);
    const change =
      gap === 0 ? "The same as" : `${Math.abs(gap)} points ${gap > 0 ? "busier" : "quieter"} than`;
    summary = `${change} the earlier average of ${Math.round(usual)}.`;
  }

  return (
    <div className="mt-5 rounded-xl bg-wash px-4 py-3">
      <h4 className="font-semibold">This month and the last 3</h4>
      <p className="text-sm text-muted">{summary}</p>
      <ul className="mt-3 space-y-2.5">
        {[month, ...previous].map((m, i) => (
          <li key={m.label}>
            <div className="flex items-baseline justify-between gap-3">
              <span className={i === 0 ? "font-semibold" : ""}>{m.label}</span>
              {m.average === null ? (
                <span className="text-sm text-muted">No checks saved</span>
              ) : (
                <span>
                  <span className="text-sm text-muted">{checks(m.readings)} </span>
                  <span className="font-semibold" style={{ color: bandFor(m.average).ink }}>
                    {Math.round(m.average)} {bandFor(m.average).status}
                  </span>
                </span>
              )}
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-rule" aria-hidden="true">
              {m.average !== null && (
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${m.average}%`,
                    background: bandFor(m.average).color,
                    opacity: i === 0 ? 1 : 0.6,
                  }}
                />
              )}
            </div>
          </li>
        ))}
      </ul>
      {tracked && (
        <p className="mt-3 border-t border-rule pt-2.5 text-sm text-muted">
          Checked automatically every 2 hours from 6 am to midnight, while BharatPulse is running.
        </p>
      )}
    </div>
  );
}

export default function TypicalBusy({ result, month, previous, tracked }) {
  const { lat, lon } = result;
  const [day, setDay] = useState(null); // null follows today in India
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [picked, setPicked] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    setPicked(null);
    api
      .typical(lat, lon, day, controller.signal)
      .then(setData)
      .catch((e) => e.name !== "AbortError" && setError(e.message));
    return () => controller.abort();
  }, [lat, lon, day]);

  const shownDay = day ?? data?.today;
  const ready = data && data.weekday === shownDay && !error;
  const slots = ready ? data.slots : [];
  const scored = slots.filter((s) => s.score !== null);
  const live = result.mode === "live_proxy" ? result.score : null;
  const current = slots.find((s) => s.now && s.score !== null);
  const peak = scored.length ? scored.reduce((a, b) => (b.score > a.score ? b : a)) : null;
  const focus = scored.find((s) => s.hour === picked) ?? current ?? peak;

  let message = null;
  if (error) message = error;
  else if (ready && !scored.length) message = data.reason;

  return (
    <section aria-labelledby="typical-title">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id="typical-title" className="text-lg font-semibold">
          Typically busy
        </h3>
        {(data?.month ?? month?.label) && (
          <p className="font-medium text-muted">{data?.month ?? month.label}</p>
        )}
      </div>

      <div className="mt-2 grid grid-cols-7 gap-1" role="group" aria-label="Day of the week">
        {DAYS.map((name, i) => (
          <button
            key={name}
            type="button"
            aria-label={i === data?.today ? `${name}, today` : name}
            aria-pressed={i === shownDay}
            onClick={() => setDay(i)}
            className={`h-9 rounded-full text-sm font-medium transition-colors ${
              i === shownDay ? "bg-tint text-survey" : "text-muted hover:bg-wash"
            }`}
          >
            {name.slice(0, 3)}
          </button>
        ))}
      </div>

      {message ? (
        <p className="mt-3 text-muted">{message}</p>
      ) : !ready ? (
        <div role="status" className="mt-3">
          <p className="h-12 text-muted">Loading the usual pattern</p>
          <div className="mt-3 animate-pulse rounded-lg bg-wash" style={{ height: CHART_PX }} />
          <div className="h-6" />
        </div>
      ) : (
        <>
          <div className="mt-3 h-12" aria-live="polite">
            <p className="leading-snug">
              <span className="font-semibold">{slotName(focus.hour)}: </span>
              <span className="font-semibold" style={{ color: bandFor(focus.score).ink }}>
                usually {bandFor(focus.score).status}
              </span>
              <span className="text-muted"> ({Math.round(focus.score)})</span>
            </p>
            <p className="text-sm text-muted">
              {focus.now && live !== null
                ? `Live now: ${Math.round(live)}. ${compare(live, focus.score)}.`
                : `Busiest on ${DAYS[shownDay]}s from ${slotName(peak.hour)}.`}
            </p>
          </div>

          <div className="relative mt-3" style={{ height: CHART_PX }}>
            {[25, 50, 75, 100].map((n) => (
              <div
                key={n}
                aria-hidden="true"
                className="absolute inset-x-0 border-t border-rule"
                style={{ bottom: `${n}%` }}
              >
                <span className="absolute right-0 -translate-y-1/2 bg-white pl-1.5 text-xs text-muted">
                  {n}
                </span>
              </div>
            ))}
            <ol className="absolute inset-y-0 right-8 left-0 flex items-end gap-1.5">
              {slots.map((slot) => {
                const on = slot === focus;
                const showLive = slot.now && live !== null;
                const text =
                  slot.score === null
                    ? `${slotName(slot.hour)}: no data`
                    : `${slotName(slot.hour)}: usually ${Math.round(slot.score)}, ${slot.status}${
                        showLive ? `. Live now ${Math.round(live)}` : ""
                      }`;
                return (
                  <li key={slot.hour} className="h-full flex-1">
                    <button
                      type="button"
                      title={text}
                      aria-label={text}
                      aria-pressed={on}
                      disabled={slot.score === null}
                      onClick={() => setPicked(slot.hour)}
                      className="relative block h-full w-full cursor-pointer rounded-t-md hover:bg-wash disabled:cursor-default"
                    >
                      <span
                        className="absolute inset-x-0 bottom-0 rounded-t-md transition-[height] duration-300"
                        style={{
                          height: slot.score === null ? 2 : `${Math.max(slot.score, 2)}%`,
                          background:
                            slot.score === null ? "var(--color-rule)" : bandFor(slot.score).color,
                          opacity: on || slot.score === null ? 1 : 0.42,
                        }}
                      />
                      {showLive && (
                        <span
                          className="absolute -inset-x-0.5 h-[3px] rounded-full bg-ink ring-2 ring-white"
                          style={{ bottom: `calc(${live}% - 1.5px)` }}
                        />
                      )}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
          <div className="mr-8 flex gap-1.5 border-t border-muted/50 pt-1 text-xs text-muted" aria-hidden="true">
            {slots.map((s, i) => (
              <span key={s.hour} className="flex-1 text-center whitespace-nowrap">
                {i % 2 === 0 ? clock(s.hour) : ""}
              </span>
            ))}
          </div>
          {current && live !== null && (
            <p className="mt-2 flex items-center gap-2 text-sm text-muted">
              <span className="h-[3px] w-5 rounded-full bg-ink" aria-hidden="true" />
              Live now
            </p>
          )}
        </>
      )}

      {ready && scored.length > 0 && (
        <p className="mt-2 text-sm text-muted">
          The bars use TomTom’s usual traffic for each weekday. They don’t adjust for festivals or
          holidays this month.
        </p>
      )}
      <MonthCompare month={month} previous={previous} tracked={tracked} />
    </section>
  );
}
