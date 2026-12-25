"""Typical-day chart: usual traffic by slot, saved for the month."""

import datetime as dt

import pytest
from test_api import CP, run

from bharatpulse.history import IST, History
from bharatpulse.sources import TomTom

ROAD = [{"latitude": 28.630, "longitude": 77.217}, {"latitude": 28.634, "longitude": 77.217}]


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(TomTom, "ROUTE_GAP_S", 0)


def test_slots_use_usual_traffic_and_are_saved(tmp_path):
    async def scenario(api, up):
        up.flow["coordinates"]["coordinate"] = ROAD
        live = (await api.get("/api/analyze", params=CP)).json()
        assert "path" not in live["traffic"]
        body = (await api.get("/api/typical", params=CP | {"day": 2})).json()
        assert [s["hour"] for s in body["slots"]] == list(range(6, 24, 2))
        # Usual speed is 75% of free flow: (1 - 0.75) * 140 = 35, against 70 live.
        gap = live["score"] - body["slots"][0]["score"]
        assert gap == pytest.approx((70 - 35) * 0.45, abs=0.2)
        times = [dt.datetime.fromisoformat(d) for d in up.departures]
        assert len(times) == 9 and all(t > dt.datetime.now(IST) for t in times)
        assert {t.weekday() for t in times} == {2}
        await api.get("/api/typical", params=CP | {"day": 2})
        assert up.calls["tomtom"] == 1 + 9

    run(tmp_path, scenario)


def test_rate_limit_is_retried_and_gaps_stay_empty(tmp_path):
    async def scenario(api, up):
        up.flow["coordinates"]["coordinate"] = ROAD
        up.route_replies = [429, 200, 500]
        slots = (await api.get("/api/typical", params=CP)).json()["slots"]
        assert slots[0]["score"] is not None  # the 429 was retried
        assert [s["hour"] for s in slots if s["score"] is None] == [8]  # the 500 was not faked

    run(tmp_path, scenario)


@pytest.mark.parametrize("case", ["no_road", "quota"])
def test_says_why_there_is_no_chart(tmp_path, case):
    async def scenario(api, up):
        if case == "quota":
            up.flow["coordinates"]["coordinate"] = ROAD
        body = (await api.get("/api/typical", params=CP)).json()
        assert body["slots"] == [] and body["reason"]
        assert up.calls["tomtom"] == 1

    run(tmp_path, scenario, limit=600 if case == "no_road" else 10)


def test_month_average_ignores_last_month(tmp_path):
    store = History(tmp_path / "h.sqlite3")
    now = dt.datetime(2026, 12, 23, 12, tzinfo=IST)
    store.record(1, 2, 90, dt.datetime(2026, 11, 30, 23, tzinfo=IST))
    assert store.month(1, 2, now)["average"] is None
    store.record(1, 2, 40, dt.datetime(2026, 12, 1, 1, tzinfo=IST))
    store.record(1, 2, 60, now)
    assert store.month(1, 2, now) == {"label": "December 2026", "average": 50, "readings": 2}


def test_last_three_months_are_kept_apart(tmp_path):
    store = History(tmp_path / "h.sqlite3")
    now = dt.datetime(2027, 1, 31, 12, tzinfo=IST)
    # Oldest first, as they would arrive. September is outside the window.
    store.record(1, 2, 99, dt.datetime(2026, 9, 30, 23, 59, tzinfo=IST))
    store.record(1, 2, 20, dt.datetime(2026, 10, 1, 0, 0, tzinfo=IST))
    store.record(1, 2, 60, dt.datetime(2026, 12, 1, 0, 0, tzinfo=IST))
    store.record(1, 2, 80, dt.datetime(2026, 12, 31, 23, 59, tzinfo=IST))
    store.record(1, 2, 10, now)
    assert store.previous_months(1, 2, now) == [
        {"label": "December 2026", "average": 70, "readings": 2},
        {"label": "November 2026", "average": None, "readings": 0},
        {"label": "October 2026", "average": 20, "readings": 1},
    ]
    assert store.month(1, 2, now)["average"] == 10
