"""End-to-end API tests with every external service faked."""

import asyncio
import json

import httpx
import pytest

import main
from bharatpulse.baseline import Baselines, canonical_state
from bharatpulse.boundaries import SAMPLE_FILE, DistrictIndex, area_km2, normalise
from bharatpulse.config import Settings
from bharatpulse.history import History

CP = {"lat": 28.632, "lon": 77.217}

ELEMENTS = [
    {"type": "node", "id": 1, "lat": 28.633, "lon": 77.219,
     "tags": {"railway": "station", "station": "subway", "name": "Rajiv Chowk"}},
    {"type": "way", "id": 2, "center": {"lat": 28.6331, "lon": 77.2191},
     "tags": {"public_transport": "station", "name": "Rajiv Chowk"}},
    {"type": "way", "id": 3, "center": {"lat": 28.63, "lon": 77.217},
     "tags": {"amenity": "marketplace", "name": "Palika Bazaar"}},
    {"type": "node", "id": 4, "lat": 28.632, "lon": 77.216, "tags": {"shop": "books", "name": "Books"}},
    {"type": "node", "id": 4, "lat": 28.632, "lon": 77.216, "tags": {"shop": "books", "name": "Books"}},
]


class Upstream:
    """Stands in for TomTom, Overpass and Nominatim and counts calls."""

    def __init__(self):
        self.calls = {"tomtom": 0, "overpass": 0, "nominatim": 0, "photon": 0, "search": 0}
        self.photon_status = self.search_status = 200
        self.tomtom_status = self.overpass_status = 200
        self.flow = {
            "currentSpeed": 20, "freeFlowSpeed": 40, "confidence": 0.9, "roadClosure": False,
            "coordinates": {"coordinate": [{"latitude": 28.632, "longitude": 77.217}]},
        }
        self.departures = []
        self.route_replies = []  # status codes to return first, then 200
        self.places = []

    async def __call__(self, request):
        host = request.url.host
        await asyncio.sleep(0.01)
        if "/search/" in request.url.path and "tomtom" in host:
            self.calls["search"] += 1
            return httpx.Response(self.search_status, json={"results": [
                {"type": "Geography", "entityType": "Municipality",
                 "address": {"freeformAddress": f"{n}, X", "municipality": "New Delhi",
                             "countrySubdivision": "Delhi"},
                 "position": {"lat": lat, "lon": 77.219}}
                for n, lat in (("Titan Gate", 28.632), ("Connaught Place", 28.632),
                               ("Connaught Place", 28.633))
            ]})
        if "tomtom" in host:
            self.calls["tomtom"] += 1
            if "calculateRoute" in request.url.path:
                self.departures.append(request.url.params["departAt"])
                status = self.route_replies.pop(0) if self.route_replies else 200
                return httpx.Response(status, json={"routes": [{"summary": {
                    "historicTrafficTravelTimeInSeconds": 200, "noTrafficTravelTimeInSeconds": 150,
                }}]})
            return httpx.Response(self.tomtom_status, json={"flowSegmentData": self.flow})
        if "overpass" in host:
            self.calls["overpass"] += 1
            return httpx.Response(self.overpass_status, json={"elements": ELEMENTS})
        if "photon" in host:
            self.calls["photon"] += 1
            return httpx.Response(self.photon_status, json={"features": [
                {"properties": {"name": n, "city": "New Delhi", "state": "Delhi"},
                 "geometry": {"coordinates": [lon, lat]}}
                for n, lat, lon in (("Connaught Place", 28.632, 77.219),
                                    ("Connaught Place", 28.633, 77.219),
                                    ("Connaught Abroad", 31.5, 74.3))
            ]})
        self.calls["nominatim"] += 1
        bounded = "bounded" in str(request.url)
        return httpx.Response(200, json=[] if bounded else self.places)


def run(tmp_path, scenario, key="test-key", limit=600):
    """Run an async scenario against the app without opening a port."""
    upstream = Upstream()

    async def go():
        settings = Settings(tomtom_api_key=key, contact="test", tomtom_daily_limit=limit)
        index = DistrictIndex(json.loads(SAMPLE_FILE.read_text()), "test")
        async with httpx.AsyncClient(transport=httpx.MockTransport(upstream)) as outbound:
            main.app.state.services = main.Services(
                settings, outbound, index, Baselines(tmp_path / "none.csv"),
                History(tmp_path / "h.sqlite3"),
            )
            transport = httpx.ASGITransport(app=main.app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as api:
                await scenario(api, upstream)

    asyncio.run(go())


def test_live_analysis_then_cache(tmp_path):
    async def scenario(api, up):
        first = (await api.get("/api/analyze", params=CP)).json()
        assert first["mode"] == "live_proxy" and first["cached"] is False
        assert first["components"]["traffic"]["score"] == 70
        # The metro node and its building count as one; the repeated shop counts once.
        assert first["poi_counts"] == {"transit": 1, "market": 1, "commercial": 1}
        assert first["district"]["name"] == "New Delhi"
        # 28.6316, 77.2168 rounds to the same 110 m cell.
        again = (await api.get("/api/analyze", params={"lat": 28.6316, "lon": 77.2168})).json()
        assert again["cached"] is True
        assert up.calls == {"tomtom": 1, "overpass": 1, "nominatim": 0, "photon": 0, "search": 0}
        hours = (await api.get("/api/history", params=CP)).json()
        assert hours["recorded_hours"] == 1 and len(hours["hours"]) == 24

    run(tmp_path, scenario)


def test_simultaneous_requests_share_one_call(tmp_path):
    async def scenario(api, up):
        replies = await asyncio.gather(*(api.get("/api/analyze", params=CP) for _ in range(20)))
        assert {r.status_code for r in replies} == {200}
        assert up.calls["tomtom"] == up.calls["overpass"] == 1

    run(tmp_path, scenario)


@pytest.mark.parametrize("case", ["bad_point", "closed", "far_road", "no_key", "outage"])
def test_falls_back_to_baseline(tmp_path, case):
    async def scenario(api, up):
        if case == "bad_point":
            up.tomtom_status = 400
        if case == "outage":
            up.tomtom_status = 503
        if case == "closed":
            up.flow["roadClosure"] = True
        if case == "far_road":
            up.flow["coordinates"]["coordinate"] = [{"latitude": 28.7, "longitude": 77.3}]
        body = (await api.get("/api/analyze", params=CP)).json()
        assert body["mode"] == "satellite_osm_baseline"
        assert body["traffic"] is None and body["warnings"]
        assert set(body["components"]) == {"commercial", "baseline"}
        assert (await api.get("/api/history", params=CP)).json()["recorded_hours"] == 0

    run(tmp_path, scenario, key="" if case == "no_key" else "test-key")


def test_quota_guard(tmp_path):
    async def scenario(api, up):
        await api.get("/api/analyze", params=CP)
        body = (await api.get("/api/analyze", params={"lat": 28.6, "lon": 77.2})).json()
        assert body["mode"] == "satellite_osm_baseline" and "quota" in body["warnings"][0]
        assert up.calls["tomtom"] == 1

    run(tmp_path, scenario, limit=1)


def test_places_outage_still_scores(tmp_path):
    async def scenario(api, up):
        up.overpass_status = 504
        body = (await api.get("/api/analyze", params=CP)).json()
        assert body["mode"] == "live_proxy" and body["poi_counts"] is None

    run(tmp_path, scenario)


def test_districts_boundary_and_bounds(tmp_path):
    async def scenario(api, up):
        listing = (await api.get("/api/districts")).json()
        assert listing["count"] == 8
        maharashtra = next(s for s in listing["states"] if s["state"] == "Maharashtra")
        assert [d["name"] for d in maharashtra["districts"]] == ["Mumbai", "Pune"]
        shape = (await api.get("/api/districts/maharashtra--pune/boundary")).json()
        assert shape["type"] == "Feature" and shape["properties"]["baseline"]["score"] > 0
        assert (await api.get("/api/districts/nope/boundary")).status_code == 404
        assert (await api.get("/api/analyze", params={"lat": 20, "lon": 70})).status_code == 422
        assert (await api.get("/api/analyze", params={"lat": 51, "lon": 0})).status_code == 422
        assert sum(up.calls.values()) == 0  # browsing costs no quota

    run(tmp_path, scenario)


def test_search_widens_to_india_and_caches(tmp_path):
    async def scenario(api, up):
        up.places = [{"name": "Hampi", "display_name": "Hampi, Karnataka", "lat": "15.33", "lon": "76.46"}]
        params = {"q": "Hampi", "district": "delhi--new-delhi"}
        body = (await api.get("/api/search", params=params)).json()
        assert body["scope"] == "india" and body["results"][0]["name"] == "Hampi"
        await api.get("/api/search", params=params)
        assert up.calls["nominatim"] == 2

    run(tmp_path, scenario)


def test_suggestions_drop_repeats_and_loose_guesses_and_cache(tmp_path):
    async def scenario(api, up):
        body = (await api.get("/api/suggest", params={"q": "Conna"})).json()
        assert [p["name"] for p in body["places"]] == ["Connaught Place"]
        assert body["places"][0]["label"] == "New Delhi, Delhi"
        await api.get("/api/suggest", params={"q": " conna "})
        assert (up.calls["search"], up.calls["photon"], up.calls["nominatim"]) == (1, 0, 0)
        assert up.calls["tomtom"] == 0  # typing never touches the traffic calls

    run(tmp_path, scenario)


def test_suggestions_fall_back_to_photon(tmp_path):
    async def scenario(api, up):
        up.search_status = 429
        body = (await api.get("/api/suggest", params={"q": "conna"})).json()
        assert "Connaught Place" in [p["name"] for p in body["places"]]
        assert up.calls["photon"] == 1

    run(tmp_path, scenario)


def test_district_suggestions_survive_an_outage(tmp_path):
    async def scenario(api, up):
        up.search_status = up.photon_status = 503
        name = next(iter(main.app.state.services.index.by_id.values())).name
        body = (await api.get("/api/suggest", params={"q": name[:4]})).json()
        assert body["places"] == [] and name in [d["name"] for d in body["districts"]]

    run(tmp_path, scenario)


def test_property_names_from_other_datasets():
    square = {"type": "Polygon", "coordinates": [[[77, 28], [78, 28], [78, 29], [77, 29], [77, 28]]]}
    features = [
        {"type": "Feature", "geometry": square, "properties": p}
        for p in ({"district": "A", "st_nm": "NCT of Delhi"}, {"dtname": "B", "stname": "ORISSA"},
                  {"DISTRICT": "C", "ST_NM": "Jammu & Kashmir"}, {"district": None, "st_nm": "Goa"})
    ]
    states = [f["properties"]["state"] for f in normalise({"features": features})["features"]]
    assert states == ["Delhi", "Odisha", "Jammu and Kashmir"]
    assert canonical_state("Andaman & Nicobar Island") == "Andaman and Nicobar Islands"


def test_area():
    from shapely.geometry import box
    assert area_km2(box(77, 28, 78, 29)) == pytest.approx(10_865, rel=0.01)
