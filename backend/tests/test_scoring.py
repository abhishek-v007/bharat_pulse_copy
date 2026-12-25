import pytest

from bharatpulse.scoring import baseline_score, classify, commercial_score, fuse, traffic_score


def test_traffic_formula_and_clamping():
    assert traffic_score(30, 40) == pytest.approx(35)
    assert traffic_score(5, 50) == 100
    assert traffic_score(60, 50) == 0


def test_live_weights():
    result = fuse(80, 60, 40)
    assert result["score"] == pytest.approx(0.45 * 80 + 0.30 * 60 + 0.25 * 40)
    assert result["mode"] == "live_proxy"


def test_fallback_weights():
    result = fuse(None, 50, 70)
    assert result["score"] == pytest.approx(0.40 * 50 + 0.60 * 70)
    assert result["mode"] == "satellite_osm_baseline"


def test_missing_places_redistributes_weight():
    result = fuse(80, None, 40)
    assert sum(c["weight"] for c in result["components"].values()) == pytest.approx(1, abs=0.01)
    assert result["score"] == pytest.approx((0.45 * 80 + 0.25 * 40) / 0.70, abs=0.05)


def test_poi_points():
    assert commercial_score({}) == 0
    assert commercial_score({"transit": 120}) == 100
    assert commercial_score({"transit": 4}) == commercial_score({"market": 5})


def test_baseline_and_bands():
    assert baseline_score(0) == 0
    assert baseline_score(20_000) == 100
    assert baseline_score(400, 30) > baseline_score(400, 0)
    assert [classify(s) for s in (24.9, 25, 50, 75)] == ["Low", "Moderate", "High", "Peak Surge"]
