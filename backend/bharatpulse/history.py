"""Stores live scores so the hourly chart shows real observations, never invented ones."""

import datetime as dt
import json
import sqlite3
from contextlib import closing
from pathlib import Path

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
KEEP_DAYS = 125  # this month and the three full months before it


class History:
    def __init__(self, path: Path):
        self._path = path
        with closing(self._connect()) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS observations "
                "(lat REAL, lon REAL, at INTEGER, hour INTEGER, score REAL)"
            )
            db.execute("CREATE INDEX IF NOT EXISTS place ON observations (lat, lon)")
            db.execute(
                "CREATE TABLE IF NOT EXISTS typical (lat REAL, lon REAL, month TEXT, "
                "weekday INTEGER, shares TEXT, PRIMARY KEY (lat, lon, month, weekday))"
            )

    def _connect(self) -> sqlite3.Connection:
        return sqlite3.connect(self._path, timeout=5)

    def record(self, lat: float, lon: float, score: float, at: dt.datetime) -> None:
        cutoff = int(at.timestamp()) - KEEP_DAYS * 86400
        with closing(self._connect()) as db, db:
            db.execute(
                "INSERT INTO observations VALUES (?, ?, ?, ?, ?)",
                (lat, lon, int(at.timestamp()), at.astimezone(IST).hour, score),
            )
            db.execute("DELETE FROM observations WHERE at < ?", (cutoff,))

    def has_reading(self, lat: float, lon: float, since: dt.datetime) -> bool:
        with closing(self._connect()) as db:
            return db.execute(
                "SELECT 1 FROM observations WHERE lat = ? AND lon = ? AND at >= ? LIMIT 1",
                (lat, lon, int(since.timestamp())),
            ).fetchone() is not None

    def latest(self, lat: float, lon: float) -> dict | None:
        """The newest live reading taken here, with its time."""
        with closing(self._connect()) as db:
            row = db.execute(
                "SELECT score, at FROM observations WHERE lat = ? AND lon = ? ORDER BY at DESC LIMIT 1",
                (lat, lon),
            ).fetchone()
        if row is None:
            return None
        at = dt.datetime.fromtimestamp(row[1], dt.UTC).isoformat(timespec="seconds")
        return {"score": row[0], "checked_at": at}

    def month(self, lat: float, lon: float, now: dt.datetime) -> dict:
        """Average of the live readings taken here since the 1st of this month (IST)."""
        local = now.astimezone(IST)
        start = local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        with closing(self._connect()) as db:
            average, readings = db.execute(
                "SELECT AVG(score), COUNT(*) FROM observations WHERE lat = ? AND lon = ? AND at >= ?",
                (lat, lon, int(start.timestamp())),
            ).fetchone()
        return {
            "label": local.strftime("%B %Y"),
            "average": None if average is None else round(average, 1),
            "readings": readings,
        }

    def previous_months(self, lat: float, lon: float, now: dt.datetime, count: int = 3) -> list:
        """The same average for each of the last `count` full months, newest first.

        A month nobody checked has no average. It is never filled with a guess.
        """
        end = now.astimezone(IST).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        months = []
        with closing(self._connect()) as db:
            for _ in range(count):
                start = (end - dt.timedelta(days=1)).replace(day=1)
                average, readings = db.execute(
                    "SELECT AVG(score), COUNT(*) FROM observations "
                    "WHERE lat = ? AND lon = ? AND at >= ? AND at < ?",
                    (lat, lon, int(start.timestamp()), int(end.timestamp())),
                ).fetchone()
                months.append({
                    "label": start.strftime("%B %Y"),
                    "average": None if average is None else round(average, 1),
                    "readings": readings,
                })
                end = start
        return months

    def typical(self, lat: float, lon: float, month: str, weekday: int) -> list | None:
        with closing(self._connect()) as db:
            row = db.execute(
                "SELECT shares FROM typical WHERE lat = ? AND lon = ? AND month = ? AND weekday = ?",
                (lat, lon, month, weekday),
            ).fetchone()
        return json.loads(row[0]) if row else None

    def save_typical(self, lat: float, lon: float, month: str, weekday: int, shares: list) -> None:
        with closing(self._connect()) as db, db:
            db.execute("DELETE FROM typical WHERE month != ?", (month,))
            db.execute(
                "INSERT OR REPLACE INTO typical VALUES (?, ?, ?, ?, ?)",
                (lat, lon, month, weekday, json.dumps(shares)),
            )

    def hourly(self, lat: float, lon: float) -> list[dict]:
        with closing(self._connect()) as db:
            rows = db.execute(
                "SELECT hour, AVG(score), COUNT(*) FROM observations "
                "WHERE lat = ? AND lon = ? GROUP BY hour",
                (lat, lon),
            ).fetchall()
        found = {hour: (round(score, 1), n) for hour, score, n in rows}
        return [
            {"hour": h, "score": found.get(h, (None, 0))[0], "samples": found.get(h, (None, 0))[1]}
            for h in range(24)
        ]
