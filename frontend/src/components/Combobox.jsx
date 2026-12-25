import { useEffect, useId, useMemo, useRef, useState } from "react";

/** Searchable dropdown following the ARIA combobox pattern. */
export default function Combobox({ label, options, value, onChange, placeholder, disabled }) {
  const id = useId();
  const listRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const selected = options.find((o) => o.value === value);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const starts = options.filter((o) => o.label.toLowerCase().startsWith(q));
    const contains = options.filter((o) => {
      const text = o.label.toLowerCase();
      return text.includes(q) && !text.startsWith(q);
    });
    return [...starts, ...contains];
  }, [options, query]);

  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const show = () => {
    if (open) return;
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (option) => {
    setOpen(false);
    if (option && option.value !== value) onChange(option.value);
  };

  const onKeyDown = (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return show();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => Math.min(Math.max(i + step, 0), Math.max(matches.length - 1, 0)));
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      pick(matches[active]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
    return undefined;
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && matches.length ? `${id}-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        disabled={disabled}
        placeholder={open && selected ? selected.label : placeholder}
        value={open ? query : (selected?.label ?? "")}
        onFocus={show}
        onClick={show}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className="h-10 w-full truncate rounded-full border border-rule bg-white px-4 text-base placeholder:text-muted hover:bg-wash disabled:bg-wash disabled:opacity-70"
      />
      {open && (
        <ul
          id={`${id}-list`}
          ref={listRef}
          role="listbox"
          aria-label={label}
          className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-xl bg-white py-2 shadow-float"
        >
          {matches.map((option, i) => (
            <li
              key={option.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={option.value === value}
              // mousedown fires before blur, so the list is still open.
              onMouseDown={(e) => {
                e.preventDefault();
                pick(option);
              }}
              onMouseMove={() => setActive(i)}
              className={`cursor-pointer px-3 py-2 ${i === active ? "bg-wash" : ""} ${
                option.value === value ? "font-semibold" : ""
              }`}
            >
              {option.label}
            </li>
          ))}
          {matches.length === 0 && (
            <li className="px-3 py-2 text-muted">Nothing matches “{query}”</li>
          )}
        </ul>
      )}
    </div>
  );
}
