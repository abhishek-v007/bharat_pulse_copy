"""Clients for the three live services. Each returns plain data or raises SourceError."""

import asyncio
import datetime as dt
import logging
import math
import time

import httpx

from .config import RADIUS_M, Settings

log = logging.getLogger("bharatpulse.sources")


class SourceError(Exception):
    """An upstream service failed. The message is safe to show to users."""


class NoTrafficData(Exception):
    """TomTom answered, but has no usable road segment here. Common in rural areas."""


def distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (
        math.sin((p2 - p1) / 2) ** 2
        + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    )
    return 2 * 6_371_009 * math.asin(math.sqrt(a))


# --- TomTom ----------------------------------------------------------------


class TomTom:
    URL = "https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/14/json"
    ROUTE_URL = "https://api.tomtom.com/routing/1/calculateRoute/{}/json"
    # Free keys allow only a few calls a second, so typical-day calls are spaced out.
    ROUTE_GAP_S = 0.3
    # Typical-day charts stop here, which keeps the rest of the day's quota for live scores.
    TYPICAL_SHARE = 0.7

    def __init__(self, client: httpx.AsyncClient, settings: Settings):
        self._client = client
        self._key = settings.tomtom_api_key
        self._limit = settings.tomtom_daily_limit
        self._day: dt.date | None = None
        self._used = 0
        self._route_lock = asyncio.Lock()

    @property
    def configured(self) -> bool:
        return bool(self._key)

    def _spend(self) -> None:
        """Count calls per UTC day. In memory, so a restart resets the count."""
        today = dt.datetime.now(dt.UTC).date()
        if today != self._day:
            self._day, self._used = today, 0
        if self._used >= self._limit:
            raise SourceError("Today's free traffic quota is used up. It resets at 05:30 IST.")
        self._used += 1

    async def flow(self, lat: float, lon: float) -> dict:
        if not self._key:
            raise SourceError("Live traffic is off because no TomTom key is set.")
        self._spend()
        params = {"key": self._key, "point": f"{lat},{lon}", "unit": "kmph"}
        try:
            response = await self._client.get(self.URL, params=params, timeout=10)
        except httpx.HTTPError as exc:
            # Log the type only: the full message can contain the URL and the key.
            log.warning("TomTom request failed: %s", type(exc).__name__)
            raise SourceError("The traffic service did not respond.") from None

        if response.status_code in (400, 404):
            raise NoTrafficData
        if response.status_code in (401, 403):
            raise SourceError("TomTom rejected the API key.")
        if response.status_code == 429:
            raise SourceError("The traffic service is rate limiting requests.")
        if response.status_code != 200:
            raise SourceError("The traffic service returned an error.")

        try:
            data = response.json()["flowSegmentData"]
            current, free = float(data["currentSpeed"]), float(data["freeFlowSpeed"])
        except (ValueError, KeyError, TypeError):
            raise NoTrafficData from None
        # A closed road has zero speed for reasons unrelated to crowds.
        if free <= 0 or data.get("roadClosure"):
            raise NoTrafficData

        line = [
            (p["latitude"], p["longitude"])
            for p in (data.get("coordinates") or {}).get("coordinate", [])
        ]
        offset = min((distance_m(lat, lon, *p) for p in line), default=None)
        if offset is not None and offset > RADIUS_M:
            raise NoTrafficData
        return {
            "current_speed": round(current, 1),
            "free_flow_speed": round(free, 1),
            "confidence": data.get("confidence"),
            "road_distance_m": round(offset) if offset is not None else None,
            "path": _nearby_stretch(line, lat, lon),
        }

    async def typical(self, path: list, departures: list[dt.datetime]) -> list[float | None]:
        """Usual speed as a share of free flow (0 to 1) along `path` at each departure time.

        TomTom builds this from past trips by weekday and time of day. A time it
        cannot answer comes back as None.
        """
        async with self._route_lock:
            today = dt.datetime.now(dt.UTC).date()
            used = self._used if today == self._day else 0
            if used + len(departures) > self._limit * self.TYPICAL_SHARE:
                raise SourceError("Typical busyness is paused to save today's traffic quota.")
            return [await self._usual_share(path, at) for at in departures]

    async def _usual_share(self, path: list, at: dt.datetime) -> float | None:
        ends = ":".join(f"{lat},{lon}" for lat, lon in (path[0], path[-1]))
        params = {"key": self._key, "departAt": at.isoformat(), "computeTravelTimeFor": "all"}
        for attempt in range(3):
            self._spend()
            await asyncio.sleep(self.ROUTE_GAP_S * (1 + 3 * attempt))
            try:
                response = await self._client.get(
                    self.ROUTE_URL.format(ends), params=params, timeout=10
                )
                if response.status_code == 429:
                    continue
                if response.status_code in (401, 403):
                    raise SourceError("This TomTom key cannot read typical traffic.")
                response.raise_for_status()
                summary = response.json()["routes"][0]["summary"]
                usual = float(summary["historicTrafficTravelTimeInSeconds"])
                clear = float(summary["noTrafficTravelTimeInSeconds"])
            except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as exc:
                log.warning("TomTom typical traffic failed: %s", type(exc).__name__)
                return None
            return min(clear / usual, 1.0) if usual > 0 and clear > 0 else None
        return None


def _nearby_stretch(line: list, lat: float, lon: float) -> list | None:
    """The part of a road inside the scored circle. TomTom segments can run for 10 km."""
    if len(line) < 2:
        return None
    gaps = [distance_m(lat, lon, *p) for p in line]
    first = last = gaps.index(min(gaps))
    while first > 0 and gaps[first - 1] <= RADIUS_M:
        first -= 1
    while last < len(line) - 1 and gaps[last + 1] <= RADIUS_M:
        last += 1
    return [line[first], line[last]] if last > first else None


# --- Overpass --------------------------------------------------------------

# Everyday destinations that draw people, one point each alongside shops and offices.
COMMERCIAL_AMENITIES = (
    "bank", "cafe", "cinema", "clinic", "college", "community_centre", "fast_food",
    "food_court", "hospital", "pharmacy", "place_of_worship", "post_office", "restaurant",
    "school", "theatre", "townhall", "university",
)
MAX_COMMERCIAL = 3000

# Hubs are printed before the capped shop list, so a cap can never drop a station.
OVERPASS_QUERY = """
[out:json][timeout:25];
(
  nwr(around:{r},{lat},{lon})[railway~"^(station|halt)$"];
  nwr(around:{r},{lat},{lon})[public_transport=station];
  nwr(around:{r},{lat},{lon})[amenity~"^(bus_station|marketplace)$"];
  nwr(around:{r},{lat},{lon})[shop=mall];
);
out center;
(
  nwr(around:{r},{lat},{lon})[shop][shop!=mall];
  nwr(around:{r},{lat},{lon})[office];
  nwr(around:{r},{lat},{lon})[amenity~"^({amenities})$"];
);
out center {limit};
"""


def categorise(tags: dict) -> tuple[str, str] | None:
    """Return (category, readable kind) for an OSM element."""
    railway, amenity, shop = tags.get("railway"), tags.get("amenity"), tags.get("shop")
    if railway in ("station", "halt"):
        metro = tags.get("station") in ("subway", "light_rail", "monorail")
        return "transit", "Metro station" if metro else "Railway station"
    if amenity == "bus_station":
        return "transit", "Bus station"
    if tags.get("public_transport") == "station":
        return "transit", "Transit station"
    if shop == "mall":
        return "market", "Mall"
    if amenity == "marketplace":
        return "market", "Market"
    kind = shop or amenity or tags.get("office")
    if not kind:
        return None
    if kind == "yes":
        kind = "shop" if shop else "office"
    return "commercial", kind.replace("_", " ").capitalize()


def summarise_pois(elements: list[dict], lat: float, lon: float) -> dict:
    pois, seen = [], set()
    for element in elements:
        ref = (element.get("type"), element.get("id"))
        found = categorise(element.get("tags") or {})
        position = element.get("center") or element
        if ref in seen or not found or "lat" not in position:
            continue
        seen.add(ref)
        category, kind = found
        tags = element["tags"]
        pois.append(
            {
                "id": f"{ref[0]}/{ref[1]}",
                "name": tags.get("name:en") or tags.get("name"),
                "category": category,
                "kind": kind,
                "lat": position["lat"],
                "lon": position["lon"],
                "distance_m": round(distance_m(lat, lon, position["lat"], position["lon"])),
            }
        )
    pois.sort(key=lambda p: p["distance_m"])

    # OSM often maps one hub as a node, a building and an area. Count it once.
    unique: list[dict] = []
    for poi in pois:
        duplicate = poi["category"] != "commercial" and any(
            other["category"] == poi["category"]
            and (not poi["name"] or not other["name"] or poi["name"] == other["name"])
            and distance_m(poi["lat"], poi["lon"], other["lat"], other["lon"]) < 250
            for other in unique
        )
        if not duplicate:
            unique.append(poi)

    counts = {"transit": 0, "market": 0, "commercial": 0}
    for poi in unique:
        counts[poi["category"]] += 1
    hubs = [p for p in unique if p["category"] != "commercial"]
    named = [p for p in unique if p["category"] == "commercial" and p["name"]]
    return {
        "counts": counts,
        "markers": hubs[:40] + named[: max(0, 60 - len(hubs[:40]))],
        "capped": counts["commercial"] >= MAX_COMMERCIAL,
    }


class Overpass:
    def __init__(self, client: httpx.AsyncClient, settings: Settings):
        self._client = client
        self._url = settings.overpass_url
        self._slots = asyncio.Semaphore(2)  # a volunteer-run service: stay polite

    async def nearby(self, lat: float, lon: float) -> dict:
        query = OVERPASS_QUERY.format(
            r=RADIUS_M, lat=lat, lon=lon,
            amenities="|".join(COMMERCIAL_AMENITIES), limit=MAX_COMMERCIAL,
        )
        try:
            async with self._slots:
                response = await self._client.post(self._url, data={"data": query}, timeout=35)
        except httpx.HTTPError as exc:
            log.warning("Overpass request failed: %s", type(exc).__name__)
            raise SourceError("OpenStreetMap did not respond, so nearby places are missing.") from None
        if response.status_code == 406:
            log.error("Overpass refused this client. Set CONTACT in .env to a real address.")
        if response.status_code != 200:
            log.warning("Overpass returned HTTP %s", response.status_code)
            raise SourceError("OpenStreetMap is busy, so nearby places are missing.")
        try:
            payload = response.json()
        except ValueError:
            raise SourceError("OpenStreetMap returned an unreadable answer.") from None
        # Overpass reports timeouts inside a 200 response.
        if "error" in str(payload.get("remark", "")).lower():
            raise SourceError("OpenStreetMap timed out, so nearby places are missing.")
        return summarise_pois(payload.get("elements", []), lat, lon)


# --- Nominatim -------------------------------------------------------------


class Nominatim:
    """Policy: at most one request a second, identified client, no autocomplete."""

    def __init__(self, client: httpx.AsyncClient, settings: Settings):
        self._client = client
        self._url = settings.nominatim_url
        self._lock = asyncio.Lock()
        self._last = 0.0

    async def search(self, query: str, bbox: tuple[float, ...] | None = None) -> list[dict]:
        params = {
            "q": query, "format": "jsonv2", "countrycodes": "in",
            "limit": 6, "accept-language": "en",
        }
        if bbox:
            west, south, east, north = bbox
            params |= {"viewbox": f"{west},{north},{east},{south}", "bounded": 1}
        async with self._lock:
            await asyncio.sleep(max(0.0, self._last + 1.1 - time.monotonic()))
            try:
                response = await self._client.get(self._url, params=params, timeout=12)
                response.raise_for_status()
                rows = response.json()
            except (httpx.HTTPError, ValueError) as exc:
                log.warning("Nominatim request failed: %s", type(exc).__name__)
                raise SourceError("Place search is unavailable. Click the map instead.") from None
            finally:
                self._last = time.monotonic()
        return [
            {
                "name": row.get("name") or row["display_name"].split(",")[0],
                "label": row["display_name"],
                "lat": float(row["lat"]),
                "lon": float(row["lon"]),
            }
            for row in rows
        ]
