"""Composite footfall score. Pure functions with no I/O, so easy to test and tune.

The weights and the traffic formula come from the product spec. The two
saturation constants below are judgement calls, not calibrated against counts.
"""

import math

LIVE_WEIGHTS = {"traffic": 0.45, "commercial": 0.30, "baseline": 0.25}
BASELINE_WEIGHTS = {"commercial": 0.40, "baseline": 0.60}

POI_POINTS = {"transit": 5, "market": 4, "commercial": 1}
# Weighted points at which the commercial score reaches 100.
POI_SATURATION = 600
# People per sq km mapped to 0 and 100 on a log scale.
DENSITY_FLOOR, DENSITY_CEILING = 10, 20_000
# Average radiance (nW/cm2/sr) treated as fully lit.
RADIANCE_CEILING = 60


def clamp(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return max(low, min(high, value))


def traffic_score(current_speed: float, free_flow_speed: float) -> float:
    if free_flow_speed <= 0:
        raise ValueError("free_flow_speed must be positive")
    return clamp((free_flow_speed - current_speed) / free_flow_speed * 100 * 1.4)


def commercial_score(counts: dict[str, int]) -> float:
    """Square-root scaling: still separates busy areas without flattening small towns."""
    points = sum(POI_POINTS[k] * counts.get(k, 0) for k in POI_POINTS)
    return clamp(100 * math.sqrt(points / POI_SATURATION))


def baseline_score(density: float, radiance: float | None = None) -> float:
    span = math.log10(DENSITY_CEILING / DENSITY_FLOOR)
    population = clamp(100 * math.log10(max(density, DENSITY_FLOOR) / DENSITY_FLOOR) / span)
    if radiance is None:
        return population
    lights = clamp(100 * math.log1p(max(radiance, 0)) / math.log1p(RADIANCE_CEILING))
    return 0.7 * population + 0.3 * lights


def classify(score: float) -> str:
    if score >= 75:
        return "Peak Surge"
    if score >= 50:
        return "High"
    if score >= 25:
        return "Moderate"
    return "Low"


def fuse(traffic: float | None, commercial: float | None, baseline: float) -> dict:
    """Combine the layers. A missing layer's weight is shared among the rest."""
    live = traffic is not None
    values = {"traffic": traffic, "commercial": commercial, "baseline": baseline}
    weights = LIVE_WEIGHTS if live else BASELINE_WEIGHTS
    present = {k: w for k, w in weights.items() if values[k] is not None}
    total = sum(present.values())
    parts = {
        k: {
            "score": round(values[k], 1),
            "weight": round(w / total, 3),
            "contribution": round(values[k] * w / total, 1),
        }
        for k, w in present.items()
    }
    score = round(sum(values[k] * w / total for k, w in present.items()), 1)
    return {
        "score": score,
        "status": classify(score),
        "mode": "live_proxy" if live else "satellite_osm_baseline",
        "components": parts,
    }
