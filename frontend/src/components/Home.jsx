import { useEffect, useState } from "react";
import { api } from "../api.js";
import { TRIPS, formatChecked } from "../density.js";
import Icon from "./Icon.jsx";
import LocalitySearch from "./LocalitySearch.jsx";
import { Brand, Meter, StatusBadge } from "./ui.jsx";

const QUICK = [
  { name: "Manali", lat: 32.243, lon: 77.189 },
  { name: "Jaisalmer", lat: 26.913, lon: 70.913 },
  { name: "Ramnagar, Jim Corbett", lat: 29.395, lon: 79.127 },
  { name: "Palolem Beach", lat: 15.01, lon: 74.023 },
];
const FIRST = 6;

function PlaceCard({ place, onSelect }) {
  const [area, ...city] = place.name.split(", ");
  const { latest } = place;
  return (
    <button
      type="button"
      onClick={() => onSelect(place.lat, place.lon, place.name)}
      className="rounded-2xl border border-rule bg-white p-5 text-left shadow-card transition hover:-translate-y-0.5 hover:border-ink/25"
    >
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate text-[17px] font-bold tracking-tight">{area}</span>
          <span className="block text-sm text-muted">{city.join(", ")}</span>
        </span>
        {latest && <StatusBadge score={latest.score} />}
      </span>
      <span className="mt-4 block">
        <Meter score={latest?.score ?? null} />
      </span>
      <span className="mt-2.5 flex justify-between gap-2 text-xs text-muted">
        <span>{latest ? `Checked ${formatChecked(latest.checked_at)}` : "Not checked yet"}</span>
        {latest && (
          <span className="font-mono font-semibold text-ink">{Math.round(latest.score)}/100</span>
        )}
      </span>
    </button>
  );
}

function PopularPlaces({ onSelect }) {
  const [places, setPlaces] = useState(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api
      .places(controller.signal)
      .then((r) => setPlaces(r.places))
      .catch((e) => e.name !== "AbortError" && setFailed(true));
    return () => controller.abort();
  }, []);

  if (places?.length === 0) return null;
  return (
    <section className="mt-14" aria-labelledby="popular-title">
      <h2 id="popular-title" className="text-xl font-bold tracking-tight">
        Popular places
      </h2>
      <p className="mt-1 text-sm text-muted">
        {failed
          ? "These didn’t load. You can still search for a place above."
          : "Our latest checks. Tap a place to see how busy it is now."}
      </p>
      {!failed && (
        <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
          {places
            ? places
                .slice(0, all ? undefined : FIRST)
                .map((p) => <PlaceCard key={p.name} place={p} onSelect={onSelect} />)
            : Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="h-[142px] animate-pulse rounded-2xl bg-track" />
              ))}
        </div>
      )}
      {!all && places?.length > FIRST && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-4 h-11 w-full rounded-xl border border-rule bg-white text-sm font-semibold hover:border-ink/25"
        >
          Show all {places.length} places
        </button>
      )}
    </section>
  );
}

export default function Home({ count, trip, onTrip, onSelect, onDistrict, onMap }) {
  return (
    <div className="h-full overflow-y-auto">
      <header className="sticky top-0 z-30 border-b border-rule bg-wash/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:px-6">
          <Brand />
          <button
            type="button"
            onClick={onMap}
            className="flex h-10 items-center gap-1.5 rounded-xl border border-rule bg-white px-3.5 text-sm font-semibold shadow-card hover:border-ink/25"
          >
            <Icon name="pin" size={18} className="text-accent" />
            Open map
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pt-10 pb-16 sm:px-6 sm:pt-14">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-[32px] leading-[1.12] font-bold tracking-[-0.03em] text-balance sm:text-[46px]">
            Check the crowd before you leave.
          </h1>
          <p className="mx-auto mt-4 max-w-xl leading-relaxed text-pretty text-muted sm:text-[17px]">
            See how busy a place is right now and the best time to go. Covers{" "}
            {count ? `${count}+ districts` : "districts"} across India.
          </p>

          <div className="mt-8 text-left">
            <LocalitySearch onSelect={onSelect} onDistrict={onDistrict} />
          </div>

          <fieldset className="mt-5">
            <legend className="sr-only">When are you going?</legend>
            <div className="inline-flex rounded-full border border-rule bg-track p-1">
              {TRIPS.map((t) => (
                <label
                  key={t.id}
                  className={`cursor-pointer rounded-full px-4 py-2 text-sm font-semibold transition has-focus-visible:outline-2 has-focus-visible:outline-accent ${
                    t.id === trip ? "bg-white shadow-sm" : "text-muted hover:text-ink"
                  }`}
                >
                  <input
                    type="radio"
                    name="trip"
                    className="sr-only"
                    checked={t.id === trip}
                    onChange={() => onTrip(t.id)}
                  />
                  {t.label}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-sm">
            <span className="w-full text-muted sm:w-auto">Quick check:</span>
            {QUICK.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => onSelect(p.lat, p.lon, p.name)}
                className="h-9 rounded-full border border-rule bg-white px-3.5 font-medium shadow-card hover:border-ink/25"
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        <PopularPlaces onSelect={onSelect} />

        <section className="mt-12 border-t border-rule pt-6" aria-label="What we check">
          <ul className="flex flex-wrap justify-center gap-x-8 gap-y-3 text-sm font-medium text-muted">
            {[
              ["car", "Live road traffic"],
              ["market", "Nearby shops and stations"],
              ["people", "People living in the area"],
            ].map(([icon, text]) => (
              <li key={icon} className="flex items-center gap-2">
                <Icon name={icon} size={18} />
                {text}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-center text-sm text-muted">
            This is an estimate of how busy an area is, not a count of people.
          </p>
        </section>
      </main>
    </div>
  );
}
