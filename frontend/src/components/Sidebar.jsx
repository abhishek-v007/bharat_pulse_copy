import { useEffect, useMemo, useState } from "react";
import { CATEGORY, TRIPS, formatChecked, formatDistance } from "../density.js";
import Combobox from "./Combobox.jsx";
import Icon from "./Icon.jsx";
import LocalitySearch from "./LocalitySearch.jsx";
import ScoreScale from "./ScoreScale.jsx";
import TripTips from "./TripTips.jsx";
import TypicalBusy, { useTypical } from "./TypicalBusy.jsx";
import { Brand, primaryButton } from "./ui.jsx";

const LAYERS = {
  traffic: "Road traffic",
  commercial: "Shops and stations",
  baseline: "People living in the area",
};

const plural = (n, { one, many }) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

/** Names only the sources that were really used for this score. */
function Sources({ result }) {
  const used = [
    result.traffic && "live traffic from TomTom",
    result.poi_counts && "places from OpenStreetMap",
    `population from ${result.baseline.source === "satellite_district" ? "WorldPop" : "the Census"}`,
  ].filter(Boolean);
  const text = new Intl.ListFormat("en-IN", { type: "conjunction" }).format(used);
  return <p className="text-sm font-medium">Based on {text}.</p>;
}

function Breakdown({ result }) {
  const { traffic, poi_counts: counts, baseline, components } = result;
  const detail = {
    traffic:
      traffic &&
      "The slower the cars, the higher the score.",
    commercial:
      counts &&
      `${plural(counts.transit, CATEGORY.transit)}, ${plural(counts.market, CATEGORY.market)}, ${plural(counts.commercial, CATEGORY.commercial)}.`,
    baseline: `${Math.round(baseline.population_density).toLocaleString("en-IN")} people per sq km. Source: ${baseline.source_label}.`,
  };
  return (
    <section>
      <h3 className="text-lg font-bold tracking-tight">How we got this score</h3>
      <dl className="mt-1 divide-y divide-rule">
        {Object.entries(components).map(([key, part]) => (
          <div key={key} className="py-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="font-medium">{LAYERS[key]}</dt>
              <dd>
                <span className="font-mono font-semibold">{Math.round(part.score)}</span>
                <span className="text-sm text-muted">, counts for {Math.round(part.weight * 100)}%</span>
              </dd>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-track" aria-hidden="true">
              <div className="h-full rounded-full bg-ink" style={{ width: `${part.score}%` }} />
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
      <h3 className="text-lg font-bold tracking-tight">Stations and markets nearby</h3>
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

function Result({ result, point, hours, trip, onClear }) {
  const [day, setDay] = useState(() => TRIPS.find((t) => t.id === trip).day());
  const typical = useTypical(result.lat, result.lon, day);
  return (
    <div className="space-y-7">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl leading-tight font-bold tracking-tight">
            {point.name ?? `${result.lat.toFixed(3)}, ${result.lon.toFixed(3)}`}
          </h2>
          <p className="text-muted">
            {result.district ? `${result.district.name}, ${result.district.state}` : ""}
            <span className="block text-sm">Covers 1.5 km around this place</span>
          </p>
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
        live={result.mode === "live_proxy"}
        checkedAt={formatChecked(result.analyzed_at)}
      />
      {result.warnings.map((w) => (
        <p key={w} className="rounded-xl bg-wash px-4 py-3 text-sm">
          {w}
        </p>
      ))}
      <TripTips result={result} typical={typical} />
      <TypicalBusy
        result={result}
        typical={typical}
        onDay={setDay}
        month={hours?.month}
        previous={hours?.previous ?? []}
        tracked={hours?.tracked ?? false}
      />
      <Hubs pois={result.pois} />
      <Breakdown result={result} />
      <div className="border-t border-rule pt-4">
        <Sources result={result} />
        <p className="mt-2 text-sm text-muted">
          This is an estimate of how busy the area is, not a count of people. Roadworks can also slow
          cars, and a crowded footpath may not slow them at all.
        </p>
      </div>
    </div>
  );
}

function DistrictIntro({ boundary, onAnalyze }) {
  const { name, state, area_km2: area, baseline, center } = boundary.properties;
  return (
    <div>
      <h2 className="text-2xl leading-tight font-bold tracking-tight">{name}</h2>
      <p className="text-sm text-muted">{state}</p>
      <p className="mt-3">
        Search for a place or tap the map to see how busy it is.
      </p>
      <p className="mt-2 text-sm text-muted">
        {area.toLocaleString("en-IN")} sq km, about{" "}
        {Math.round(baseline.population_density).toLocaleString("en-IN")} people per sq km
      </p>
      <button
        type="button"
        onClick={() => onAnalyze(center[0], center[1], `Centre of ${name}`)}
        className={`mt-4 ${primaryButton}`}
      >
        Check the middle of the district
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
      <Waiting slow="Still checking. Large cities can take up to 30 seconds.">
        Checking traffic and nearby places…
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
            className={`mt-3 ${primaryButton}`}
          >
            Try again
          </button>
        )}
      </div>
    );
  } else if (result && point) {
    body = (
      <Result
        key={`${result.lat},${result.lon}`}
        result={result}
        point={point}
        hours={props.hours}
        trip={props.trip}
        onClear={props.onClear}
      />
    );
  } else if (boundary) {
    body = <DistrictIntro boundary={boundary} onAnalyze={props.onAnalyze} />;
  } else if (catalog && !districtId) {
    body = <p>Search for a place, choose a district, or tap the map.</p>;
  }

  return (
    <aside className="pointer-events-none absolute inset-0 z-[1100] flex flex-col justify-between gap-3 md:right-auto md:w-[424px] md:justify-start md:p-3">
      <div className="pointer-events-auto relative z-10 m-3 mb-0 shrink-0 space-y-2.5 rounded-2xl bg-white p-3 shadow-float md:m-0">
        <div className="flex items-center justify-between gap-2 px-1">
          <h1>
            <Brand />
          </h1>
          <a href="#" className="rounded-lg px-2.5 py-2 text-sm font-semibold text-muted hover:bg-wash hover:text-ink">
            Home
          </a>
        </div>
        {catalogError ? (
          <div role="alert">
            <p>{catalogError}</p>
            <button
              type="button"
              onClick={props.onRetryCatalog}
              className={`mt-3 ${primaryButton}`}
            >
              Try again
            </button>
          </div>
        ) : !catalog ? (
          <Waiting slow="Still loading. The first visit can take a minute.">
            Loading districts…
          </Waiting>
        ) : (
          <>
            {catalog.is_sample && (
              <p className="border-l-4 border-[#f5b90b] bg-wash px-3 py-2 text-sm">
                Showing {catalog.count} sample districts with rough outlines. Run the boundary
                download in the README to load all of India.
              </p>
            )}
            <LocalitySearch key={districtId} district={district} onSelect={props.onAnalyze} onDistrict={props.onPickDistrict} />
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
                placeholder={stateName ? "Choose a district" : "Pick a state first"}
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
        <div className="pointer-events-auto max-h-[56%] min-h-0 overflow-y-auto overscroll-contain rounded-t-2xl bg-white px-5 pt-5 pb-6 shadow-float md:max-h-none md:rounded-2xl">
          {body}
        </div>
      )}
    </aside>
  );
}
