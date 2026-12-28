"""CrowdFinder API.

External services are called only when someone analyses a point or searches.
Listing districts and drawing boundaries costs no quota.
"""

import asyncio
import datetime as dt
import logging
from collections import Counter
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

import httpx
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from bharatpulse.baseline import Baselines
from bharatpulse.boundaries import District, DistrictIndex
from bharatpulse.cache import AsyncTTLCache
from bharatpulse.config import DATA_DIR, RADIUS_M, Settings
from bharatpulse.history import IST, History
from bharatpulse.scoring import classify, commercial_score, fuse, traffic_score
from bharatpulse.sources import NoTrafficData, Nominatim, Overpass, Photon, SourceError, TomTom, TomTomSearch
from bharatpulse.tracker import Tracker

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
# httpx logs full URLs at INFO, which would write the TomTom key to the logs.
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("bharatpulse")

DAY = 86400
# Two-hour slots shown in the typical-day chart. Each is read at its midpoint.
SLOTS = range(6, 24, 2)
RETRY_TTL = 60  # keep a result with a failed source only briefly

Lat = Annotated[float, Query(ge=6, le=38, description="Latitude")]
Lon = Annotated[float, Query(ge=68, le=98, description="Longitude")]


class Services:
    """Everything the endpoints share, built once at startup."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient, index: DistrictIndex,
                 baselines: Baselines, history: History,
                 tracked: Path = DATA_DIR / "tracked_places.json"):
        self.settings = settings
        self.index = index
        self.baselines = baselines
        self.history = history
        self.tomtom = TomTom(client, settings)
        self.overpass = Overpass(client, settings)
        self.nominatim = Nominatim(client, settings)
        self.suggesters = [TomTomSearch(client, settings), Photon(client, settings)]
        self.analyses = AsyncTTLCache(maxsize=5000)
        self.places = AsyncTTLCache(maxsize=2000)  # shops change slowly: kept for a day
        self.searches = AsyncTTLCache(maxsize=2000)
        self.suggestions = AsyncTTLCache(maxsize=5000)
        self.typicals = AsyncTTLCache(maxsize=2000)
        self.tracker = Tracker(tracked, SLOTS, history, self.check)

    def find_district(self, ref: str | None) -> District | None:
        """Accept a district id, or a district name when that name is unique."""
        if not ref:
            return None
        if ref in self.index.by_id:
            return self.index.by_id[ref]
        matches = [d for d in self.index.by_id.values() if d.name.lower() == ref.lower()]
        return matches[0] if len(matches) == 1 else None

    async def analyse(self, lat: float, lon: float, district: District | None) -> dict:
        """Run traffic and places together, then fuse them with the baseline."""

        async def traffic():
            return await self.tomtom.flow(lat, lon)

        async def places():
            value, _ = await self.places.get_or_create(
                (lat, lon), lambda: self.overpass.nearby(lat, lon), lambda _: DAY
            )
            return value

        flow, pois = await asyncio.gather(traffic(), places(), return_exceptions=True)
        warnings, retry_soon = [], False

        if isinstance(flow, NoTrafficData):
            warnings.append("There is no live traffic for the roads here.")
            flow = None
        elif isinstance(flow, SourceError):
            warnings.append(str(flow))
            retry_soon = self.tomtom.configured
            flow = None
        elif isinstance(flow, BaseException):
            raise flow

        if isinstance(pois, SourceError):
            warnings.append(str(pois))
            retry_soon = True
            pois = None
        elif isinstance(pois, BaseException):
            raise pois

        if flow and (flow["confidence"] or 1) < 0.5:
            warnings.append("Few cars are sharing their speed here, so this could be off.")
        if pois and pois["capped"]:
            warnings.append("There are more than 3,000 shops here, so we stopped counting.")

        baseline = self.baselines.lookup(
            district.id if district else None, district.state if district else None
        )
        result = fuse(
            traffic_score(flow["current_speed"], flow["free_flow_speed"]) if flow else None,
            commercial_score(pois["counts"]) if pois else None,
            baseline["score"],
        )
        path = flow.pop("path") if flow else None
        now = dt.datetime.now(dt.UTC)
        if result["mode"] == "live_proxy" and pois:
            try:
                await asyncio.to_thread(self.history.record, lat, lon, result["score"], now)
            except Exception:  # the chart is optional, the score is not
                log.exception("Could not record history")

        return {
            **result,
            "lat": lat,
            "lon": lon,
            "radius_m": RADIUS_M,
            "district": (
                {"id": district.id, "name": district.name, "state": district.state}
                if district else None
            ),
            "traffic": flow,
            "poi_counts": pois["counts"] if pois else None,
            "pois": pois["markers"] if pois else [],
            "baseline": baseline,
            "warnings": warnings,
            "analyzed_at": now.isoformat(timespec="seconds"),
            "_retry_soon": retry_soon,
            "_path": path,
        }

    async def analysis(self, lat: float, lon: float, district: District | None):
        """The shared analysis for a rounded point: (result, came from cache)."""
        return await self.analyses.get_or_create(
            (lat, lon, district.id if district else None),
            lambda: self.analyse(lat, lon, district),
            lambda r: RETRY_TTL if r["_retry_soon"] else self.settings.cache_ttl,
        )

    async def check(self, lat: float, lon: float) -> None:
        """One automatic reading: the same analysis a visitor would trigger."""
        await self.analysis(lat, lon, self.index.locate(lat, lon))

    async def typical_shares(self, lat: float, lon: float, path: list, weekday: int,
                             now: dt.datetime) -> list:
        """Usual speed share per slot, fetched once per place, weekday and month."""
        month = now.strftime("%Y-%m")
        saved = await asyncio.to_thread(self.history.typical, lat, lon, month, weekday)
        if saved:
            return saved
        day = now + dt.timedelta(days=(weekday - now.weekday()) % 7)
        departures = [day.replace(hour=h + 1, minute=0, second=0, microsecond=0) for h in SLOTS]
        # TomTom only plans ahead, so hours already gone use the same weekday next week.
        departures = [d if d > now else d + dt.timedelta(days=7) for d in departures]
        shares = await self.tomtom.typical(path, departures)
        if None not in shares:
            await asyncio.to_thread(self.history.save_typical, lat, lon, month, weekday, shares)
        return shares


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = Settings()
    if not settings.tomtom_api_key:
        log.warning("TOMTOM_API_KEY is not set: every score will be a baseline estimate.")
    if not settings.contact:
        log.warning("CONTACT is not set: OpenStreetMap services may refuse requests.")
    index = await asyncio.to_thread(DistrictIndex.load, settings)
    baselines = Baselines(DATA_DIR / "district_baseline.csv")
    log.info("Loaded %d districts from %s", len(index.by_id), index.source)
    async with httpx.AsyncClient(headers={"User-Agent": settings.user_agent}) as client:
        app.state.services = Services(
            settings, client, index, baselines, History(DATA_DIR / "history.sqlite3")
        )
        # Without a key there are no live readings to collect.
        checks = asyncio.create_task(app.state.services.tracker.run()) if settings.tomtom_api_key else None
        yield
        if checks:
            checks.cancel()


app = FastAPI(title="CrowdFinder API", version="1.0.0", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(Settings().allowed_origins),
    allow_methods=["GET"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health(request: Request) -> dict:
    s: Services = request.app.state.services
    return {
        "status": "ok",
        "districts": len(s.index.by_id),
        "boundary_source": s.index.source,
        "live_traffic": s.tomtom.configured,
        "district_baselines": len(s.baselines),
    }


@app.get("/api/districts")
async def list_districts(request: Request) -> dict:
    """States with their districts. Each district's outline is at `boundary_url`."""
    s: Services = request.app.state.services
    return {
        "states": s.index.grouped(),
        "count": len(s.index.by_id),
        "source": s.index.source,
        "is_sample": s.index.is_sample,
        "live_traffic": s.tomtom.configured,
        "boundary_url": "/api/districts/{id}/boundary",
    }


@app.get("/api/districts/{district_id}/boundary")
async def district_boundary(request: Request, district_id: str) -> dict:
    """One district as a GeoJSON Feature, with its baseline figures."""
    s: Services = request.app.state.services
    district = s.index.by_id.get(district_id)
    if district is None:
        raise HTTPException(404, "District not found.")
    feature = s.index.feature(district)
    feature["properties"]["baseline"] = s.baselines.lookup(district.id, district.state)
    return feature


@app.get("/api/places")
async def places(request: Request) -> dict:
    """The automatically checked places with their newest saved reading. Spends no quota."""
    s: Services = request.app.state.services

    def read() -> list:
        return [
            p | {"latest": s.history.latest(p["lat"], p["lon"])} for p in s.tracker.places()
        ]

    return {"places": await asyncio.to_thread(read)}


@app.get("/api/search")
async def search(
    request: Request,
    q: Annotated[str, Query(min_length=2, max_length=120)],
    district: str | None = None,
) -> dict:
    """Find a locality in the chosen district, then in all of India if nothing matches."""
    s: Services = request.app.state.services
    area = s.find_district(district)
    text = " ".join(q.split())

    async def run() -> dict:
        if area:
            rows = await s.nominatim.search(text, area.geometry.bounds)
            # The search box is a rectangle, so drop hits in neighbouring districts.
            inside = [
                r for r in rows
                if (hit := s.index.locate(r["lat"], r["lon"])) and hit.id == area.id
            ]
            if inside:
                return {"scope": "district", "results": inside}
        return {"scope": "india", "results": await s.nominatim.search(text)}

    try:
        value, _ = await s.searches.get_or_create(
            (text.lower(), area.id if area else None), run, lambda _: DAY
        )
    except SourceError as exc:
        raise HTTPException(503, str(exc)) from None
    return value


@app.get("/api/suggest")
async def suggest(
    request: Request,
    q: Annotated[str, Query(min_length=2, max_length=120)],
    district: str | None = None,
) -> dict:
    """Matches to show while someone types: places first, then district names.

    District names come from our own list, so they still work if both services are down.
    """
    s: Services = request.app.state.services
    area = s.find_district(district)
    text = " ".join(q.lower().split())

    async def run() -> list:
        near = area.geometry.representative_point() if area else None
        words = text.split()

        def matches(row: dict) -> bool:
            """Every typed word starts a word of the name. TomTom also returns loose guesses."""
            name = row["name"].lower().split()
            return all(any(part.startswith(w) for part in name) for w in words)

        rows, answered = [], False
        for source in s.suggesters:
            try:
                rows += await source.suggest(text, (near.y, near.x) if near else None)
                answered = True
            except SourceError:
                continue
            if any(map(matches, rows)):
                break
        if not answered:
            raise SourceError("Suggestions aren't available right now.")
        # Loose guesses still help with a spelling mistake, when nothing matches properly.
        rows = [r for r in rows if matches(r)] or rows
        found, seen = [], set()
        for row in rows:
            home = s.index.locate(row["lat"], row["lon"])
            key = (row["name"].lower(), row["label"].lower())
            if key in seen or (home is None and not s.index.is_sample):
                continue  # a repeat, or just across the border
            seen.add(key)
            found.append((not (area and home and home.id == area.id), row))
        found.sort(key=lambda pair: pair[0])  # the chosen district first, otherwise the service's order
        # At most two of one name, unless there is nothing else to show.
        names, first, spare = Counter(), [], []
        for _, row in found:
            name = row["name"].lower()
            names[name] += 1
            (first if names[name] <= 2 else spare).append(row)
        return (first + spare)[:7]

    try:
        places, _ = await s.suggestions.get_or_create(
            (text, area.id if area else None), run, lambda _: DAY
        )
    except SourceError:
        places = []
    districts = [
        {"id": d.id, "name": d.name, "state": d.state}
        for d in s.index.by_id.values()
        if any(part.startswith(text) for part in (d.name.lower(), *d.name.lower().split()))
    ]
    # "goa" should find North Goa before Goalpara.
    districts.sort(key=lambda d: f" {text} " not in f" {d['name'].lower()} ")
    return {"places": places, "districts": districts[:3]}


@app.get("/api/analyze")
async def analyze(request: Request, lat: Lat, lon: Lon, district: str | None = None) -> dict:
    """Composite footfall score for the 1.5 km around a point.

    Coordinates are rounded to 3 decimals (about 110 m) and results are shared
    for 20 minutes. The point decides the district; `district` is only a hint
    used when the point cannot be matched to a polygon.
    """
    s: Services = request.app.state.services
    lat, lon = round(lat, 3), round(lon, 3)
    found = s.index.locate(lat, lon)
    if found is None:
        if not s.index.is_sample:
            raise HTTPException(422, "That place is outside India. Pick a place inside India.")
        found = s.find_district(district)

    result, cached = await s.analysis(lat, lon, found)
    return {k: v for k, v in result.items() if not k.startswith("_")} | {"cached": cached}


@app.get("/api/history")
async def history(request: Request, lat: Lat, lon: Lon) -> dict:
    """Average live score by hour (IST) from past visits to this spot."""
    s: Services = request.app.state.services
    hours = await asyncio.to_thread(s.history.hourly, round(lat, 3), round(lon, 3))
    here = (round(lat, 3), round(lon, 3), dt.datetime.now(dt.UTC))
    month = await asyncio.to_thread(s.history.month, *here)
    previous = await asyncio.to_thread(s.history.previous_months, *here)
    return {
        "hours": hours,
        "recorded_hours": sum(h["samples"] > 0 for h in hours),
        "month": month,
        "previous": previous,
        "tracked": s.tracker.tracks(*here[:2]),
    }


@app.get("/api/typical")
async def typical(
    request: Request,
    lat: Lat,
    lon: Lon,
    day: Annotated[int | None, Query(ge=0, le=6, description="0 is Monday")] = None,
) -> dict:
    """How busy this spot usually is through one weekday, in two-hour slots (IST).

    Uses TomTom's usual traffic for the road that was scored, combined with the same
    places and population figures as the live score, so the two can be compared.
    The first request for a place and weekday spends one TomTom call per slot.
    """
    s: Services = request.app.state.services
    lat, lon = round(lat, 3), round(lon, 3)
    now = dt.datetime.now(IST)
    weekday = now.weekday() if day is None else day
    reply = {"weekday": weekday, "today": now.weekday(), "month": now.strftime("%B %Y")}

    found = s.index.locate(lat, lon)
    if found is None and not s.index.is_sample:
        raise HTTPException(422, "That place is outside India. Pick a place inside India.")
    result, _ = await s.analysis(lat, lon, found)
    if not result["_path"]:
        return reply | {"slots": [], "reason": "We don't have usual busy hours for the roads here."}
    try:
        shares, _ = await s.typicals.get_or_create(
            (lat, lon, now.strftime("%Y-%m"), weekday),
            lambda: s.typical_shares(lat, lon, result["_path"], weekday, now),
            lambda v: RETRY_TTL if None in v else DAY,
        )
    except SourceError as exc:
        return reply | {"slots": [], "reason": str(exc)}
    if all(v is None for v in shares):
        return reply | {"slots": [], "reason": "Usual busy hours didn't load. Try again in a minute."}

    parts = {k: v["score"] for k, v in result["components"].items()}
    slots = []
    for hour, share in zip(SLOTS, shares, strict=True):
        score = None
        if share is not None:
            score = fuse(traffic_score(share, 1), parts.get("commercial"), parts["baseline"])["score"]
        slots.append({
            "hour": hour,
            "score": score,
            "status": None if score is None else classify(score),
            "now": weekday == now.weekday() and hour <= now.hour < hour + 2,
        })
    return reply | {"slots": slots, "reason": None}
