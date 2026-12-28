// A bright base map in the spirit of today's Google Maps: aqua water, mint land, pale streets
// and slate main roads. Tiles are free OpenStreetMap data from OpenFreeMap, with no key.
import northOutline from "./northOutline.json";

const C = {
  sea: "#87d2ea",
  land: "#d3f6e0",
  park: "#aeedc6",
  city: "#f1f1f3",
  sand: "#faf0da",
  street: "#dcdfe6",
  main: "#b4c2d2",
  highway: "#8ca3c0",
  text: "#3c4350",
  halo: "#ffffff",
};

const TILES = "https://tiles.openfreemap.org";
const zoom = (...stops) => ["interpolate", ["exponential", 1.4], ["zoom"], ...stops];
const name = ["coalesce", ["get", "name_en"], ["get", "name:latin"], ["get", "name"]];
const is = (key, ...values) => ["in", ["get", key], ["literal", values]];

const fill = (id, source, color, filter, extra = {}) => ({
  id, type: "fill", source: "map", "source-layer": source,
  ...(filter && { filter }), paint: { "fill-color": color }, ...extra,
});
const line = (id, source, color, width, filter, extra = {}) => ({
  id, type: "line", source: "map", "source-layer": source, filter,
  layout: { "line-cap": "round", "line-join": "round" },
  paint: { "line-color": color, "line-width": width, ...extra.paint },
  ...(extra.minzoom && { minzoom: extra.minzoom }),
});
const label = (id, source, filter, size, { font = "Regular", color = C.text, layout, ...extra } = {}) => ({
  id, type: "symbol", source: "map", "source-layer": source, filter,
  layout: {
    "text-field": name, "text-font": [`Noto Sans ${font}`], "text-size": size,
    "text-max-width": 8, ...layout,
  },
  paint: { "text-color": color, "text-halo-color": C.halo, "text-halo-width": 1.4 },
  ...extra,
});

// Disputed lines are left out, except where India claims them. The rest of India's northern
// outline is missing from the tiles, so it comes from the outer edge of our own district data.
const agreed = [
  "all",
  ["!=", ["get", "maritime"], 1],
  ["any", ["all", ["!=", ["get", "disputed"], 1], ["!", ["has", "claimed_by"]]], ["==", ["get", "claimed_by"], "IN"]],
];

export const MAP_STYLE = {
  version: 8,
  glyphs: `${TILES}/fonts/{fontstack}/{range}.pbf`,
  sources: {
    map: { type: "vector", url: `${TILES}/planet` },
    north: { type: "geojson", data: northOutline },
  },
  layers: [
    {
      id: "land", type: "background",
      paint: { "background-color": ["interpolate", ["linear"], ["zoom"], 9, C.land, 13, C.city] },
    },
    fill("built-up", "landuse", C.city, is("class", "residential", "suburb", "neighbourhood", "commercial", "industrial", "retail")),
    fill("shops", "landuse", "#fdf3da", is("class", "commercial", "retail"), { minzoom: 12 }),
    fill("hospital", "landuse", "#fde7e7", is("class", "hospital"), { minzoom: 12 }),
    fill("sand", "landcover", C.sand, is("class", "sand")),
    fill("green", "landcover", C.park, is("class", "wood", "grass", "wetland"), {
      paint: { "fill-color": C.park, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.45, 13, 0.85] },
    }),
    fill("park", "park", C.park, ["in", "Polygon", ["geometry-type"]], {
      paint: { "fill-color": C.park, "fill-opacity": 0.75 },
    }),
    fill("water", "water", C.sea),
    line("river", "waterway", C.sea, zoom(8, 0.8, 14, 3, 18, 10), ["!=", ["get", "brunnel"], "tunnel"]),
    fill("airport", "aeroway", "#e3e6ec", ["in", "Polygon", ["geometry-type"]], { minzoom: 11 }),
    line("rail", "transportation", "#c5cad3", zoom(10, 0.6, 16, 2), is("class", "rail", "transit"), { minzoom: 10 }),
    line("path", "transportation", C.street, zoom(15, 0.6, 19, 3), is("class", "path", "track"), { minzoom: 15 }),
    line("street", "transportation", C.street, zoom(12, 0.6, 15, 3, 19, 18), is("class", "minor", "service"), { minzoom: 12 }),
    line("tertiary", "transportation", "#cbd3de", zoom(10, 0.6, 14, 3, 19, 22), is("class", "tertiary"), { minzoom: 10 }),
    line("main", "transportation", C.main, zoom(8, 0.7, 14, 4, 19, 26), is("class", "secondary", "primary"), { minzoom: 8 }),
    line("highway", "transportation", C.highway, zoom(5, 0.6, 9, 1.8, 14, 5, 19, 30), is("class", "trunk", "motorway"), { minzoom: 5 }),
    {
      id: "building", type: "fill", source: "map", "source-layer": "building", minzoom: 15,
      paint: { "fill-color": "#e6e7ec", "fill-outline-color": "#d6d9e0" },
    },
    line("state-line", "boundary", "#93a0ae", zoom(4, 0.6, 10, 1.4), ["all", ["==", ["get", "admin_level"], 4], agreed], {
      paint: { "line-dasharray": [3, 2] },
    }),
    line("country-line", "boundary", "#5f6b7a", zoom(4, 1.1, 10, 2.4), ["all", ["==", ["get", "admin_level"], 2], agreed]),
    {
      // Far out, the tiles merge the Line of Control with ordinary borders, so cover it.
      id: "north-cover", type: "fill", source: "north", maxzoom: 5,
      filter: ["in", "Polygon", ["geometry-type"]], paint: { "fill-color": C.land },
    },
    {
      id: "north-line", type: "line", source: "north",
      filter: ["in", "LineString", ["geometry-type"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#5f6b7a", "line-width": zoom(4, 1.1, 10, 2.4) },
    },

    label("street-name", "transportation_name", is("class", "minor", "tertiary", "secondary", "primary", "trunk", "motorway"), zoom(13, 10, 18, 14), {
      minzoom: 13, layout: { "symbol-placement": "line", "text-max-width": 99 },
    }),
    label("water-name", "water_name", ["has", "name"], zoom(4, 11, 12, 14), { font: "Italic", color: "#1f6f8b" }),
    label("park-name", "poi", is("class", "park", "stadium", "golf", "zoo"), 11, { color: "#0f7a4d", minzoom: 14 }),
    label("place-small", "place", is("class", "village", "suburb", "neighbourhood", "quarter", "hamlet"), zoom(10, 10.5, 15, 14), {
      minzoom: 10, layout: { "symbol-sort-key": ["coalesce", ["get", "rank"], 99] },
    }),
    label("town", "place", is("class", "town"), zoom(7, 11, 13, 16), { minzoom: 7 }),
    label("state", "place", is("class", "state"), zoom(4, 10, 8, 14), {
      color: "#66707f", minzoom: 4.5, maxzoom: 8, layout: { "text-transform": "uppercase", "text-letter-spacing": 0.08 },
    }),
    label("city", "place", is("class", "city"), zoom(4, 11.5, 12, 20), {
      font: "Bold", minzoom: 4, maxzoom: 14, layout: { "symbol-sort-key": ["coalesce", ["get", "rank"], 99] },
    }),
    label("country", "place", is("class", "country"), zoom(3, 12, 7, 18), { font: "Bold", maxzoom: 7 }),
  ],
};
