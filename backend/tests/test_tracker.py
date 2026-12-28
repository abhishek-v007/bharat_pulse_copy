"""Automatic checks: once per slot, no repeats, no runaway quota use."""

import asyncio
import datetime as dt
import json

import pytest

from bharatpulse import tracker
from bharatpulse.history import IST, History
from bharatpulse.tracker import Tracker, load_places, slot_start

SLOTS = range(6, 24, 2)
A, B = {"name": "A", "lat": 1, "lon": 2}, {"name": "B", "lat": 3, "lon": 4}


def at(hour, minute=0):
    return dt.datetime(2026, 12, 23, hour, minute, tzinfo=IST)


@pytest.fixture
def setup(tmp_path, monkeypatch):
    monkeypatch.setattr(tracker, "PAUSE_S", 0)
    path = tmp_path / "places.json"
    path.write_text(json.dumps([A, B]))
    history, calls = History(tmp_path / "h.sqlite3"), []
    clock = {"now": at(9), "fail": set()}

    async def check(lat, lon):
        calls.append((lat, lon))
        if lat in clock["fail"]:
            raise RuntimeError
        history.record(lat, lon, 50, clock["now"])

    made = Tracker(path, SLOTS, history, check)

    def go(now):
        clock["now"] = now
        return asyncio.run(made.round(now))

    return go, calls, clock, history, path


def test_waits_for_the_middle_of_a_slot():
    assert slot_start(at(8, 59), SLOTS) is None
    assert slot_start(at(9), SLOTS) == slot_start(at(9, 59), SLOTS) == at(8)
    assert slot_start(at(23, 30), SLOTS) == at(22)
    assert slot_start(at(3), SLOTS) is slot_start(at(5, 30), SLOTS) is None


def test_one_reading_per_place_and_slot(setup):
    go, calls, *_ = setup
    assert [go(at(9)), go(at(9, 1)), go(at(10)), go(at(11))] == [2, 0, 0, 2]
    assert calls == [(1, 2), (3, 4)] * 2


def test_a_visitor_check_counts(setup):
    go, calls, _, history, _ = setup
    history.record(1, 2, 70, at(8, 10))
    assert go(at(9)) == 1 and calls == [(3, 4)]


def test_failures_stop_after_two_tries_and_do_not_block_others(setup):
    go, calls, clock, *_ = setup
    clock["fail"] = {1}
    assert [go(at(9, m)) for m in range(5)] == [2, 1, 0, 0, 0]
    clock["fail"] = set()
    assert go(at(11)) == 2  # a new slot starts fresh


def test_broken_or_missing_list_checks_nothing(setup):
    go, calls, _, _, path = setup
    path.write_text("[{")
    assert go(at(9)) == 0
    path.unlink()
    assert go(at(9)) == 0 and calls == [] and load_places(path) == []


def test_latest_reading_is_the_newest_and_never_invented(tmp_path):
    history = History(tmp_path / "h.sqlite3")
    assert history.latest(1, 2) is None
    history.record(1, 2, 70, at(10))
    history.record(1, 2, 40, at(8))
    latest = history.latest(1, 2)
    assert latest["score"] == 70
    assert dt.datetime.fromisoformat(latest["checked_at"]) == at(10)
