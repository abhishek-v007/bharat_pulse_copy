import { useEffect, useMemo, useState } from "react";
import { CATEGORY, formatDistance } from "../density.js";
import Combobox from "./Combobox.jsx";
import Icon from "./Icon.jsx";
import LocalitySearch from "./LocalitySearch.jsx";
import ScoreScale from "./ScoreScale.jsx";
import TypicalBusy from "./TypicalBusy.jsx";

const LAYERS = {
  traffic: "Traffic congestion",
  commercial: "Shops and stations",
  baseline: "Usual population",
};

const plural = (n, { one, many }) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

function SourcePill({ result }) {
  const live = result.mode === "live_proxy";
  // Name only the layers that were really used for this score.
  const sources = [
    "Live Traffic",
    result.poi_counts && "OSM",
    result.baseline.source === "satellite_district" ? "Satellite Baseline" : "Census Baseline",
  ].filter(Boolean);
  return (
    <p
      className={`inline-block rounded-full px-3 py-1 text-sm font-medium ${
        live ? "bg-tint text-survey" : "bg-wash text-ink"
      }`}
    >
      {live ? sources.join(" + ") : "Baseline Estimate"}
    </p>
  );
}

function Breakdown({ result }) {
  const { traffic, poi_counts: counts, baseline, components } = result;
  const detail = {
    traffic:
      traffic &&
      `Moving at ${traffic.current_speed} km/h. Free flow is ${traffic.free_flow_speed} km/h.`,
    commercial:
      counts &&
      `${plural(counts.transit, CATEGORY.transit)}, ${plural(counts.market, CATEGORY.market)}, ${plural(counts.commercial, CATEGORY.commercial)}.`,
    baseline: `${Math.round(baseline.population_density).toLocaleString("en-IN")} people per sq km. ${baseline.source_label}.`,
  };
  return (
    <section>
      <h3 className="text-lg font-semibold">What makes up the score</h3>
      <dl className="mt-1 divide-y divide-rule">
        {Object.entries(components).map(([key, part]) => (
          <div key={key} className="py-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="font-medium">{LAYERS[key]}</dt>
              <dd>
                <span className="font-semibold">{Math.round(part.score)}</span>
                <span className="text-sm text-muted"> at {Math.round(part.weight * 100)}% weight</span>
              </dd>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-wash" aria-hidden="true">
              <div className="h-full rounded-full bg-survey" style={{ width: `${part.score}%` }} />
            </div>
            <dd className="mt-1.5 text-sm text-muted">{detail[key]}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Hubs({ pois }) {
  const hubs = pois.filter((p) => p.category !== "commercial").slice(0, 6);
  if (!hubs.length) return null;
  return (
    <section>
      <h3 className="text-lg font-semibold">Nearest hubs</h3>
      <ul className="mt-1">
        {hubs.map((hub) => (
          <li key={hub.id} className="flex items-center gap-3 py-1.5">
            <span
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white"
              style={{ background: CATEGORY[hub.category].color }}
            >
              <Icon name={hub.category} size={18} />
            </span>
            <span className="min-w-0 flex-1 truncate">{hub.name ?? hub.kind}</span>
            <span className="text-sm text-muted">{formatDistance(hub.distance_m)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Result({ result, point, hours, onClear }) {
  const time = new Date(result.analyzed_at).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl leading-tight font-semibold">
            {point.name ?? `${result.lat.toFixed(3)}, ${result.lon.toFixed(3)}`}
          </h2>
          <p className="text-muted">
            {result.district ? `${result.district.name}, ${result.district.state}` : ""}
          </p>
          <p className="text-sm text-muted">Within 1.5 km, at {time} IST</p>
        </div>
        <button
          type="button"
          onClick={onClear}
          aria-label="Close this place"
          className="-mt-1 -mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-wash"
        >
          <Icon name="close" />
        </button>
      </div>
      <ScoreScale
        score={result.score}
        status={result.status}
        live={result.mode === "live_proxy"}
      />
      {result.warnings.map((w) => (
        <p key={w} className="rounded-xl bg-wash px-4 py-3 text-sm">
          {w}
        </p>
      ))}
      <TypicalBusy
        key={`${result.lat},${result.lon}`}
        result={result}
        month={hours?.month}
        previous={hours?.previous ?? []}
        tracked={hours?.tracked ?? false}
      />
      <Hubs pois={result.pois} />
      <Breakdown result={result} />
      <div className="border-t border-rule pt-4">
        <SourcePill result={result} />
        <p className="mt-3 text-sm text-muted">
          This is an estimate of how busy the area is, not a count of people. Heavy traffic can also
          come from roadworks, and a crowded footpath may not slow any cars.
        </p>
      </div>
    </div>
  );
}

function DistrictIntro({ boundary, onAnalyze }) {
  const { name, state, area_km2: area, baseline, center } = boundary.properties;
  return (
    <div>
      <h2 className="text-2xl leading-tight font-semibold">{name}</h2>
      <p className="text-sm text-muted">{state}</p>
      <p className="mt-3">
        {area.toLocaleString("en-IN")} sq km, with a baseline of {Math.round(baseline.score)} out of
        100 before live traffic and nearby places are counted.
      </p>
      <p className="mt-3">Pick a place on the map or search a locality to get a live score.</p>
      <button
        type="button"
        onClick={() => onAnalyze(center[0], center[1], `Centre of ${name}`)}
        className="mt-4 h-10 rounded-full bg-survey px-5 font-semibold text-white hover:bg-ink"
      >
        Score the district centre
      </button>
    </div>
  );
}

/** Free hosting sleeps when idle, so explain a slow first load. */
function Waiting({ children, slow }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 5000);
    return () => clearTimeout(timer);
  }, []);
  return <p role="status">{late ? slow : children}</p>;
}

export default function Sidebar(props) {
  const { catalog, catalogError, stateName, districtId, boundary, point, result } = props;

  const stateOptions = useMemo(
    () => (catalog?.states ?? []).map((s) => ({ value: s.state, label: s.state })),
    [catalog],
  );
  const districts = catalog?.states.find((s) => s.state === stateName)?.districts ?? [];
  const districtOptions = districts.map((d) => ({ value: d.id, label: d.name }));
  const district = districts.find((d) => d.id === districtId);

  let body;
  if (props.loading) {
    body = (
      <Waiting slow="Still working. OpenStreetMap can take up to 30 seconds in dense areas.">
        Checking traffic and nearby places
      </Waiting>
    );
  } else if (props.error) {
    body = (
      <div role="alert">
        <p>{props.error}</p>
        {point && (
          <button
            type="button"
            onClick={() => props.onAnalyze(point.lat, point.lon, point.name)}
            className="mt-3 h-10 rounded-full bg-survey px-5 font-semibold text-white hover:bg-ink"
          >
            Try again
          </button>
        )}
      </div>
    );
  } else if (result && point) {
    body = <Result result={result} point={point} hours={props.hours} onClear={props.onClear} />;
  } else if (boundary) {
    body = <DistrictIntro boundary={boundary} onAnalyze={props.onAnalyze} />;
  } else if (catalog && !districtId) {
    body = <p>Choose a state and district, or pick any place on the map.</p>;
  }

  return (
    <aside className="pointer-events-none absolute inset-0 z-[1100] flex flex-col justify-between gap-3 md:right-auto md:w-[424px] md:justify-start md:p-3">
      <div className="pointer-events-auto relative z-10 m-3 mb-0 shrink-0 space-y-2.5 rounded-3xl bg-white p-3 shadow-float md:m-0">
        <h1 className="flex items-baseline gap-2 px-2 pt-0.5">
          <span className="text-lg leading-none font-bold" style={{ fontStretch: "112%" }}>
            BharatPulse
          </span>
          <span className="truncate text-sm text-muted">How busy is it right now?</span>
        </h1>
        {catalogError ? (
          <div role="alert">
            <p>{catalogError}</p>
            <button
              type="button"
              onClick={props.onRetryCatalog}
              className="mt-3 h-10 rounded-full bg-survey px-5 font-semibold text-white hover:bg-ink"
            >
              Load districts again
            </button>
          </div>
        ) : !catalog ? (
          <Waiting slow="Starting the server. On free hosting this can take a minute.">
            Loading districts
          </Waiting>
        ) : (
          <>
            {catalog.is_sample && (
              <p className="border-l-4 border-[#e9bd35] bg-wash px-3 py-2 text-sm">
                Showing {catalog.count} sample districts with rough outlines. Run the boundary
                download in the README to load all of India.
              </p>
            )}
            <LocalitySearch key={districtId} district={district} onSelect={props.onAnalyze} />
            <div className="grid grid-cols-2 gap-2">
              <Combobox
                label="State or UT"
                placeholder="Choose a state"
                options={stateOptions}
                value={stateName}
                onChange={props.onState}
              />
              <Combobox
                label="District"
                placeholder={stateName ? "Choose a district" : "State first"}
                options={districtOptions}
                value={districtId}
                onChange={props.onDistrict}
                disabled={!stateName}
              />
            </div>
          </>
        )}
      </div>

      {body && (
        <div className="pointer-events-auto max-h-[56%] min-h-0 overflow-y-auto overscroll-contain rounded-t-3xl bg-white px-5 pt-5 pb-6 shadow-float md:max-h-none md:rounded-3xl">
          {body}
        </div>
      )}
    </aside>
  );
}
