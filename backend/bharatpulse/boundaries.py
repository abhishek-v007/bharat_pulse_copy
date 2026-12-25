"""District polygons: loading, normalising and point-in-district lookup.

Load order: local file, configured URL, geoBoundaries API, bundled sample.
"""

import json
import logging
import math
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path

import httpx
from shapely import STRtree
from shapely.geometry import Point, mapping, shape
from shapely.ops import transform, unary_union
from shapely.validation import make_valid

from .baseline import canonical_state
from .config import DATA_DIR, Settings

log = logging.getLogger("bharatpulse.boundaries")

LOCAL_FILE = DATA_DIR / "india_districts.geojson"
SAMPLE_FILE = DATA_DIR / "sample_districts.geojson"
GEOBOUNDARIES_API = "https://www.geoboundaries.org/api/current/gbOpen/IND/{level}/"

# Property names used by the common open datasets, compared in lower case.
DISTRICT_KEYS = ("district", "dtname", "district_n", "dist_name", "shapename", "name_2", "name")
STATE_KEYS = ("st_nm", "stname", "state", "state_name", "statename", "name_1")

EARTH_RADIUS_KM = 6371.0088
# Coastlines are simplified, so a seafront pin can fall just outside its polygon.
SNAP_DEGREES = 0.03


@dataclass
class District:
    id: str
    name: str
    state: str
    geometry: object
    area_km2: float

    def summary(self) -> dict:
        west, south, east, north = self.geometry.bounds
        centre = self.geometry.representative_point()  # always inside the polygon
        return {
            "id": self.id,
            "name": self.name,
            "bbox": [round(v, 4) for v in (west, south, east, north)],
            "center": [round(centre.y, 4), round(centre.x, 4)],
        }


def slugify(text: str) -> str:
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")


def area_km2(geometry) -> float:
    """Area on a sphere, using the Lambert cylindrical equal-area projection."""

    def project(x, y, z=None):
        def one(lon, lat):
            return (
                EARTH_RADIUS_KM * math.radians(lon),
                EARTH_RADIUS_KM * math.sin(math.radians(lat)),
            )

        if hasattr(x, "__iter__"):
            pairs = [one(lon, lat) for lon, lat in zip(x, y)]
            return [p[0] for p in pairs], [p[1] for p in pairs]
        return one(x, y)

    return transform(project, geometry).area


def _first(props: dict, keys: tuple[str, ...]) -> str:
    lowered = {str(k).lower(): v for k, v in props.items()}
    return next((str(lowered[k]).strip() for k in keys if lowered.get(k)), "")


def normalise(collection: dict) -> dict:
    """Return a GeoJSON collection whose features carry only `district` and `state`."""
    features = []
    for feature in collection.get("features", []):
        props = feature.get("properties") or {}
        district, state = _first(props, DISTRICT_KEYS), _first(props, STATE_KEYS)
        if district and state and feature.get("geometry"):
            features.append(
                {
                    "type": "Feature",
                    "properties": {"district": district, "state": canonical_state(state)},
                    "geometry": feature["geometry"],
                }
            )
    return {"type": "FeatureCollection", "features": features}


def _get_json(client: httpx.Client, url: str) -> dict:
    response = client.get(url)
    response.raise_for_status()
    return response.json()


def _download_geoboundaries(client: httpx.Client) -> dict:
    """geoBoundaries districts carry no state name, so join them to the state layer."""
    layers = {}
    for level in ("ADM1", "ADM2"):
        meta = _get_json(client, GEOBOUNDARIES_API.format(level=level))
        layers[level] = _get_json(client, meta["simplifiedGeometryGeoJSON"])
    states = [
        (make_valid(shape(f["geometry"])), f["properties"]["shapeName"])
        for f in layers["ADM1"]["features"]
    ]
    tree = STRtree([g for g, _ in states])
    for feature in layers["ADM2"]["features"]:
        point = make_valid(shape(feature["geometry"])).representative_point()
        feature["properties"]["state"] = states[int(tree.nearest(point))][1]
    return layers["ADM2"]


def download(settings: Settings) -> tuple[dict, str]:
    """Fetch boundaries from the web. Raises RuntimeError if every source fails."""
    sources = (
        (settings.districts_url, lambda c: _get_json(c, settings.districts_url)),
        ("geoBoundaries", _download_geoboundaries),
    )
    headers = {"User-Agent": settings.user_agent}
    with httpx.Client(timeout=60, follow_redirects=True, headers=headers) as client:
        for name, fetch in sources:
            try:
                collection = normalise(fetch(client))
                # Guards against an error page or a single-state file.
                if len(collection["features"]) < 500:
                    raise ValueError(f"only {len(collection['features'])} usable districts")
                return collection, name
            except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
                log.warning("Boundary source %s failed: %s", name, exc)
    raise RuntimeError("No boundary source could be downloaded")


class DistrictIndex:
    def __init__(self, collection: dict, source: str, is_sample: bool = False):
        self.source = source
        self.is_sample = is_sample
        shapes: dict[str, list] = {}
        names: dict[str, tuple[str, str]] = {}
        for feature in normalise(collection)["features"]:
            props = feature["properties"]
            geometry = shape(feature["geometry"])
            if not geometry.is_valid:
                geometry = make_valid(geometry)
            if geometry.is_empty:
                continue
            district_id = f"{slugify(props['state'])}--{slugify(props['district'])}"
            shapes.setdefault(district_id, []).append(geometry)
            names[district_id] = (props["district"], props["state"])

        self.by_id: dict[str, District] = {}
        for district_id, parts in shapes.items():
            geometry = parts[0] if len(parts) == 1 else unary_union(parts)
            name, state = names[district_id]
            self.by_id[district_id] = District(
                district_id, name, state, geometry, area_km2(geometry)
            )
        if not self.by_id:
            raise ValueError("No usable districts in boundary file")
        self._items = list(self.by_id.values())
        self._tree = STRtree([d.geometry for d in self._items])

    @classmethod
    def load(cls, settings: Settings, local: Path = LOCAL_FILE) -> "DistrictIndex":
        if local.exists():
            try:
                return cls(json.loads(local.read_text(encoding="utf-8")), "local file")
            except (ValueError, KeyError) as exc:
                log.error("Ignoring unreadable %s: %s", local, exc)
        try:
            collection, source = download(settings)
            try:
                local.write_text(json.dumps(collection, separators=(",", ":")), encoding="utf-8")
            except OSError as exc:  # read-only disk: fine, keep it in memory
                log.warning("Could not save boundaries: %s", exc)
            return cls(collection, source)
        except RuntimeError:
            log.error("Using the bundled sample. Run: python -m scripts.fetch_boundaries")
            sample = json.loads(SAMPLE_FILE.read_text(encoding="utf-8"))
            return cls(sample, "bundled sample", is_sample=True)

    def grouped(self) -> list[dict]:
        states: dict[str, list[dict]] = {}
        for district in self._items:
            states.setdefault(district.state, []).append(district.summary())
        return [
            {"state": state, "districts": sorted(items, key=lambda d: d["name"])}
            for state, items in sorted(states.items())
        ]

    def locate(self, lat: float, lon: float) -> District | None:
        point = Point(lon, lat)
        for i in self._tree.query(point):
            if self._items[int(i)].geometry.covers(point):
                return self._items[int(i)]
        if self.is_sample:
            return None
        nearest = self._items[int(self._tree.nearest(point))]
        return nearest if nearest.geometry.distance(point) <= SNAP_DEGREES else None

    def feature(self, district: District) -> dict:
        # About 200 m tolerance: invisible at district zoom, much smaller payload.
        outline = district.geometry.simplify(0.002, preserve_topology=True)
        return {
            "type": "Feature",
            "id": district.id,
            "properties": {
                **district.summary(),
                "state": district.state,
                "area_km2": round(district.area_km2),
            },
            "geometry": mapping(outline),
        }
