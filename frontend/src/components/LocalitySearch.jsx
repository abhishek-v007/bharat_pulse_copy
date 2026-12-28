import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api.js";
import Icon from "./Icon.jsx";
import { primaryButton } from "./ui.jsx";

const PAUSE_MS = 300; // wait for a short pause in typing before asking

/** Exact names first, then districts with the typed word ("goa" finds North Goa), then the rest. */
function asOptions({ places, districts }, text) {
  const rank = (o) => {
    const [name, typed] = [o.name.toLowerCase(), text.toLowerCase()];
    if (name === typed) return 0;
    return o.isDistrict && ` ${name} `.includes(` ${typed} `) ? 1 : 2;
  };
  const all = [
    ...places.map((p) => ({ ...p, key: `${p.lat},${p.lon}`, detail: p.label })),
    ...districts.map((d) => ({ ...d, key: d.id, detail: `District in ${d.state}`, isDistrict: true })),
  ];
  return all.sort((a, b) => rank(a) - rank(b)); // keeps the order within each rank
}

/**
 * Suggestions appear while typing (from TomTom, or Photon as a backup). Check runs a fuller search through
 * Nominatim, whose policy forbids search-as-you-type: never call api.search on change.
 */
export default function LocalitySearch({ district, onSelect, onDistrict }) {
  const id = useId();
  const listRef = useRef(null);
  const full = useRef(null); // the running full search
  const [query, setQuery] = useState("");
  const [list, setList] = useState(null); // { text, options, elsewhere }
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const text = query.trim();
  const districtId = district?.id;

  useEffect(() => () => full.current?.abort(), []);

  useEffect(() => {
    if (text.length < 2) {
      setList(null);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api
        .suggest(text, districtId, controller.signal)
        .then((found) => {
          setList({ text, options: asOptions(found, text) });
          setActive(-1);
        })
        .catch(() => {}); // suggestions are a bonus: Check still works
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text, districtId]);

  const options = list?.options ?? [];
  const showing = open && options.length > 0;

  useEffect(() => {
    if (showing && active >= 0) listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [showing, active]);

  const pick = (option) => {
    full.current?.abort();
    setBusy(false);
    setOpen(false);
    setMessage(null);
    setQuery(option.name);
    if (option.isDistrict) onDistrict(option);
    else onSelect(option.lat, option.lon, option.name);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (text.length < 2) return;
    if (showing && active >= 0) return pick(options[active]);
    // Go straight there when the top suggestion is exactly what was typed.
    if (list?.text === text && options[0]?.name.toLowerCase() === text.toLowerCase()) return pick(options[0]);

    full.current?.abort();
    const current = new AbortController();
    full.current = current;
    setBusy(true);
    setMessage(null);
    try {
      const found = await api.search(text, districtId, current.signal);
      if (current.signal.aborted) return undefined;
      if (found.results.length) {
        setList({
          text,
          options: asOptions({ places: found.results, districts: [] }, text),
          elsewhere: Boolean(district) && found.scope === "india",
        });
        setActive(-1);
        setOpen(true);
      } else {
        setOpen(false);
        setMessage(`We couldn’t find “${text}”. Check the spelling, or pick the place on the map.`);
      }
    } catch (e) {
      if (e.name !== "AbortError") setMessage(e.message);
    } finally {
      if (full.current === current) setBusy(false);
    }
    return undefined;
  };

  const onKeyDown = (event) => {
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && options.length) {
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      // Moving past either end returns to the text box.
      setActive((i) => ((i + 1 + step + options.length + 1) % (options.length + 1)) - 1);
    } else if (event.key === "Escape" && showing) {
      event.preventDefault(); // keep the text, close the list
      setOpen(false);
    }
  };

  return (
    <form onSubmit={submit} role="search">
      <label htmlFor={id} className="sr-only">
        {district ? `Place in ${district.name}` : "Place name"}
      </label>
      <div className="relative">
        <div className="flex h-14 items-center rounded-2xl border border-rule bg-white pr-1.5 pl-4 shadow-card focus-within:border-ink focus-within:ring-4 focus-within:ring-ink/5">
          <Icon name="search" className="mr-2.5 text-muted" />
          <input
            id={id}
            type="search"
            role="combobox"
            aria-expanded={showing}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={showing && active >= 0 ? `${id}-${active}` : undefined}
            autoComplete="off"
            enterKeyHint="search"
            value={query}
            maxLength={120}
            onChange={(e) => {
              setQuery(e.target.value);
              setMessage(null);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={onKeyDown}
            placeholder={district ? `Search in ${district.name}` : "Where are you going?"}
            className="h-full min-w-0 flex-1 ring-on-parent bg-transparent text-base placeholder:text-muted"
          />
          <button type="submit" disabled={busy} className={primaryButton}>
            {busy ? "Checking" : "Check"}
          </button>
        </div>
        {showing && (
          <div
            // Keeps the text box focused, so scrolling or tapping the list does not close it.
            onMouseDown={(e) => e.preventDefault()}
            className="absolute inset-x-0 top-full z-40 mt-2 overflow-hidden rounded-2xl border border-rule bg-white shadow-float"
          >
            {list.elsewhere && (
              <p className="border-b border-rule px-4 py-2.5 text-sm text-muted">
                No match in {district.name}. These are from the rest of India.
              </p>
            )}
            <ul
              id={`${id}-list`}
              ref={listRef}
              role="listbox"
              aria-label="Matching places"
              className="max-h-80 overflow-y-auto overscroll-contain py-1.5"
            >
              {options.map((option, i) => (
                <li
                  key={option.key}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onClick={() => pick(option)}
                  onMouseMove={() => setActive(i)}
                  className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 ${i === active ? "bg-wash" : ""}`}
                >
                  <Icon name={option.isDistrict ? "area" : "pin"} size={20} className="text-muted" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{option.name}</span>
                    <span className="block truncate text-sm text-muted">{option.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <p aria-live="polite" className={message ? "mt-2 text-sm" : "sr-only"}>
        {message ?? (showing ? `${options.length} matching places` : "")}
      </p>
    </form>
  );
}
