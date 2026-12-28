"""Checks a short list of places through the day, so monthly averages are fair.

Without this, a place's average depends on when people happen to search for it.
Each place gets one live reading in every two-hour slot of the typical-day chart.
Edit data/tracked_places.json to change the list. It is re-read before each round.
"""

import asyncio
import datetime as dt
import json
import logging
from collections import Counter
from pathlib import Path

from .history import IST

log = logging.getLogger("bharatpulse.tracker")

MAX_PLACES = 20  # 9 checks a day each: 180 of the 600 daily traffic calls
MAX_TRIES = 2  # per place and slot, so an outage cannot drain the quota
PAUSE_S = 3  # between places: Overpass is a shared volunteer service
WAKE_S = 60


def load_places(path: Path) -> list[dict]:
    """Valid places only. A broken file is logged and skips the round."""
    if not path.exists():
        return []
    try:
        rows = json.loads(path.read_text(encoding="utf-8"))
        places = [
            {"name": str(r["name"]), "lat": round(float(r["lat"]), 3), "lon": round(float(r["lon"]), 3)}
            for r in rows
        ]
    except (OSError, ValueError, KeyError, TypeError) as exc:
        log.error("Ignoring %s: %s", path.name, type(exc).__name__)
        return []
    if len(places) > MAX_PLACES:
        log.warning("Only the first %d tracked places are checked.", MAX_PLACES)
    return places[:MAX_PLACES]


def slot_start(now: dt.datetime, hours: range) -> dt.datetime | None:
    """The current slot, once its midpoint has passed. None overnight or before then."""
    local = now.astimezone(IST)
    for hour in hours:
        if hour + 1 <= local.hour < hour + hours.step:
            return local.replace(hour=hour, minute=0, second=0, microsecond=0)
    return None


class Tracker:
    def __init__(self, path: Path, hours: range, history, check):
        """`check(lat, lon)` runs a normal live analysis, which records its own reading."""
        self._path, self._hours, self._history, self._check = path, hours, history, check
        self._tries: Counter = Counter()

    def places(self) -> list[dict]:
        return load_places(self._path)

    def tracks(self, lat: float, lon: float) -> bool:
        return any((p["lat"], p["lon"]) == (lat, lon) for p in self.places())

    async def round(self, now: dt.datetime) -> int:
        """Check every place that has no reading in this slot yet. Returns how many ran."""
        start = slot_start(now, self._hours)
        if start is None:
            return 0
        self._tries = Counter({k: n for k, n in self._tries.items() if k[0] == start})
        ran = 0
        for place in self.places():
            lat, lon = place["lat"], place["lon"]
            key = (start, lat, lon)
            if self._tries[key] >= MAX_TRIES:
                continue
            if await asyncio.to_thread(self._history.has_reading, lat, lon, start):
                continue
            if ran:
                await asyncio.sleep(PAUSE_S)
            self._tries[key] += 1
            ran += 1
            try:
                await self._check(lat, lon)
            except Exception as exc:  # one bad place must not stop the rest
                log.warning("Automatic check of %s failed: %s", place["name"], type(exc).__name__)
        if ran:
            log.info("Automatic checks: %d places for the %s slot", ran, start.strftime("%H:%M"))
        return ran

    async def run(self) -> None:
        while True:
            try:
                await self.round(dt.datetime.now(dt.UTC))
            except Exception:
                log.exception("Automatic checks hit an error and will retry")
            await asyncio.sleep(WAKE_S)
