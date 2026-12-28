const BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

async function get(path, params = {}, signal) {
  const query = new URLSearchParams(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== null),
  );
  let response;
  try {
    response = await fetch(`${BASE}${path}${query.size ? `?${query}` : ""}`, { signal });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("Can't reach the server. Check your connection and try again.");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    const detail = typeof body?.detail === "string" ? body.detail : null;
    throw new Error(detail ?? "The server couldn't answer. Try again in a minute.");
  }
  return body;
}

export const api = {
  districts: (signal) => get("/api/districts", {}, signal),
  places: (signal) => get("/api/places", {}, signal),
  boundary: (id, signal) => get(`/api/districts/${encodeURIComponent(id)}/boundary`, {}, signal),
  search: (q, district, signal) => get("/api/search", { q, district }, signal),
  suggest: (q, district, signal) => get("/api/suggest", { q, district }, signal),
  analyze: (lat, lon, district, signal) => get("/api/analyze", { lat, lon, district }, signal),
  history: (lat, lon, signal) => get("/api/history", { lat, lon }, signal),
  typical: (lat, lon, day, signal) => get("/api/typical", { lat, lon, day }, signal),
};
