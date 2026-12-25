const PATHS = {
  search: "M10.5 4a6.5 6.5 0 1 0 4 11.6l4.7 4.7 1.4-1.4-4.7-4.7A6.5 6.5 0 0 0 10.5 4m0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9",
  close: "m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z",
  transit: "M7 3h10a3 3 0 0 1 3 3v9a3 3 0 0 1-2.6 3L19 20v1h-2l-2.5-3h-5L7 21H5v-1l1.6-2A3 3 0 0 1 4 15V6a3 3 0 0 1 3-3m-1 4v4h12V7zm2 6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3m8 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3",
  market: "M8 8V7a4 4 0 0 1 8 0v1h3l1 12H4L5 8zm2 0h4V7a2 2 0 0 0-4 0z",
};

export const iconSvg = (name, size, fill) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="${fill}" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;

export default function Icon({ name, size = 22, className = "" }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  );
}
