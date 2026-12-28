import { useEffect } from "react";
import L from "leaflet";
import "maplibre-gl/dist/maplibre-gl.css";
import "@maplibre/maplibre-gl-leaflet";
import {
  Circle,
  CircleMarker,
  GeoJSON,
  MapContainer,
  Marker,
  Popup,
  ZoomControl,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { BANDS, CATEGORY, bandFor, formatDistance } from "../density.js";
import { MAP_STYLE } from "../mapStyle.js";
import { iconSvg } from "./Icon.jsx";

const INDIA = [
  [6.5, 68],
  [35.7, 97.5],
];
// How far the map can be dragged, so a hard swipe cannot leave the region.
const REGION = [
  [-12, 40],
  [48, 125],
];
const RADIUS_M = 1500;
const CREDIT =
  '<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/** The base map. Falls back to plain OpenStreetMap images where WebGL is missing. */
function BaseMap() {
  const map = useMap();
  useEffect(() => {
    let layer;
    try {
      layer = L.maplibreGL({ style: MAP_STYLE, attributionControl: false }).addTo(map);
    } catch {
      layer?.remove();
      layer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(map);
    }
    map.attributionControl.addAttribution(CREDIT);
    return () => {
      map.attributionControl.removeAttribution(CREDIT);
      layer.remove();
    };
  }, [map]);
  return null;
}

const badge = (category) =>
  L.divIcon({
    className: "map-icon",
    iconSize: [26, 26],
    html: `<span style="display:grid;place-items:center;width:26px;height:26px;border-radius:50%;border:2px solid #fff;background:${CATEGORY[category].color};box-shadow:0 1px 3px rgb(0 0 0/.35)">${iconSvg(category, 15, "#fff")}</span>`,
  });
const BADGES = { transit: badge("transit"), market: badge("market") };

const PIN = L.divIcon({
  className: "map-icon",
  iconSize: [34, 44],
  iconAnchor: [17, 43],
  html: `<svg viewBox="0 0 34 44" width="34" height="44" aria-hidden="true"><path d="M17 1.5A15.5 15.5 0 0 0 1.5 17c0 10.5 12 15.500 15.5 26C20.500 32.500 32.500 27.500 32.500 17A15.500 15.500 0 0 0 17 1.500z" fill="#11161c" stroke="#fff" stroke-width="2"/><circle cx="17" cy="17" r="5.500" fill="#fff"/></svg>`,
});

/** Screen space covered by the floating panel, so the camera can centre on what is left. */
const covered = (map) => {
  const { x, y } = map.getSize();
  return x >= 768 ? { left: 424, top: 0, bottom: 0 } : { left: 0, top: 170, bottom: y * 0.5 };
};

function PickOnClick({ onPick }) {
  useMapEvents({ click: ({ latlng }) => onPick(latlng.lat, latlng.lng) });
  return null;
}

/** Moves the map: to the district when one is chosen, to the pin when one is set. */
function Camera({ boundary, point }) {
  const map = useMap();
  const lat = point?.lat;
  const lon = point?.lon;

  useEffect(() => {
    if (!boundary || lat !== undefined) return;
    const [west, south, east, north] = boundary.properties.bbox;
    const { left, top, bottom } = covered(map);
    map.fitBounds([[south, west], [north, east]], {
      paddingTopLeft: [left + 24, top + 24],
      paddingBottomRight: [24, Math.min(bottom, 230) + 24],
    });
  }, [map, boundary, lat]);

  useEffect(() => {
    if (lat === undefined) return;
    // Keep the visitor's zoom if they are already close enough to see the circle.
    const zoom = Math.max(map.getZoom(), 14);
    const { left, top, bottom } = covered(map);
    const centre = map.project([lat, lon], zoom).subtract([left / 2, (top - bottom) / 2]);
    map.setView(map.unproject(centre, zoom), zoom);
  }, [map, lat, lon]);

  // The map shares the screen with the panel, so its size can change without a window resize.
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  return null;
}

function Legend({ showPlaces }) {
  return (
    <div className="pointer-events-none absolute right-16 bottom-7 z-[1000] hidden rounded-2xl bg-white px-4 py-2 text-sm shadow-float lg:block">
      <ul className="flex gap-4">
        {BANDS.map((band) => (
          <li key={band.status} className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full" style={{ background: band.color }} />
            {band.status}
          </li>
        ))}
      </ul>
      {showPlaces && (
        <ul className="mt-1.5 flex gap-4">
          {Object.values(CATEGORY).map((c) => (
            <li key={c.label} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />
              {c.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function MapView({ boundary, point, result, loading, onPick }) {
  const color = result ? bandFor(result.score).color : "#11161c";
  return (
    <>
      <MapContainer bounds={INDIA} maxBounds={REGION} maxBoundsViscosity={1} minZoom={4} maxZoom={19} zoomControl={false} className="h-full w-full">
        <BaseMap />
        <ZoomControl position="bottomright" />
        <PickOnClick onPick={onPick} />
        <Camera boundary={boundary} point={point} />

        {boundary && (
          <GeoJSON
            key={boundary.id}
            data={boundary}
            interactive={false}
            style={{
              color: "#11161c",
              weight: 2.5,
              dashArray: "2 6",
              fillColor: "#11161c",
              fillOpacity: point ? 0 : 0.07,
            }}
          />
        )}

        {point && (
          <Circle
            center={[point.lat, point.lon]}
            radius={RADIUS_M}
            interactive={false}
            pathOptions={{
              color,
              weight: 2,
              fillColor: color,
              fillOpacity: result ? 0.16 : 0.06,
              dashArray: loading ? "6 6" : null,
            }}
          />
        )}

        {(result?.pois ?? []).map((poi) => {
          const popup = (
            <Popup>
              <strong>{poi.name ?? poi.kind}</strong>
              <br />
              {poi.name ? `${poi.kind}, ` : ""}
              {formatDistance(poi.distance_m)} away
            </Popup>
          );
          return BADGES[poi.category] ? (
            <Marker
              key={poi.id}
              position={[poi.lat, poi.lon]}
              icon={BADGES[poi.category]}
              title={poi.name ?? poi.kind}
            >
              {popup}
            </Marker>
          ) : (
            <CircleMarker
              key={poi.id}
              center={[poi.lat, poi.lon]}
              radius={4}
              bubblingMouseEvents={false}
              pathOptions={{
                color: "#ffffff",
                weight: 1.5,
                fillColor: CATEGORY[poi.category].color,
                fillOpacity: 1,
              }}
            >
              {popup}
            </CircleMarker>
          );
        })}

        {point && (
          <Marker
            position={[point.lat, point.lon]}
            icon={PIN}
            interactive={false}
            keyboard={false}
            zIndexOffset={1000}
          />
        )}
      </MapContainer>
      <Legend showPlaces={Boolean(result?.pois.length)} />
    </>
  );
}
