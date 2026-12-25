import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api.js";
import Icon from "./Icon.jsx";

/**
 * Searches on submit only. OpenStreetMap's Nominatim policy forbids
 * search-as-you-type, so do not add a debounced onChange here.
 */
export default function LocalitySearch({ district, onSelect }) {
  const id = useId();
  const controller = useRef(null);
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => controller.current?.abort(), []);

  const submit = async (event) => {
    event.preventDefault();
    const text = query.trim();
    if (text.length < 2) return;
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setBusy(true);
    setAnswer(null);
    setMessage(null);
    try {
      const found = await api.search(text, district?.id, current.signal);
      if (found.results.length) setAnswer(found);
      else setMessage(`No place in India matches “${text}”. Check the spelling, or click the map.`);
    } catch (e) {
      if (e.name !== "AbortError") setMessage(e.message);
    } finally {
      if (controller.current === current) setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} role="search">
      <label htmlFor={id} className="sr-only">
        {district ? `Locality or landmark in ${district.name}` : "Locality or landmark"}
      </label>
      <div className="flex h-12 items-center rounded-full bg-wash pr-1 pl-5 focus-within:outline-2 focus-within:outline-survey">
        <input
          id={id}
          type="search"
          value={query}
          maxLength={120}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={district ? `Search in ${district.name}` : "Search a market, station or area"}
          className="h-full min-w-0 flex-1 ring-on-parent bg-transparent text-base placeholder:text-muted"
        />
        <button
          type="submit"
          disabled={busy}
          aria-label={busy ? "Searching" : "Search"}
          className="grid h-10 w-10 place-items-center rounded-full text-survey hover:bg-tint disabled:animate-pulse"
        >
          <Icon name="search" />
        </button>
      </div>
      <div aria-live="polite">
        {message && <p className="mt-2 text-sm">{message}</p>}
        {answer && district && answer.scope === "india" && (
          <p className="mt-2 text-sm text-muted">
            Nothing in {district.name}. These are from the rest of India.
          </p>
        )}
      </div>
      {answer && (
        <ul className="-mx-3 mt-2 max-h-72 overflow-y-auto">
          {answer.results.map((place) => (
            <li key={`${place.lat},${place.lon}`}>
              <button
                type="button"
                onClick={() => {
                  setAnswer(null);
                  setQuery(place.name);
                  onSelect(place.lat, place.lon, place.name);
                }}
                className="block w-full px-5 py-2 text-left hover:bg-wash"
              >
                <span className="block font-medium">{place.name}</span>
                <span className="block truncate text-sm text-muted">{place.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
