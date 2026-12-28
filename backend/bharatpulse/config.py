"""Settings, read once from the environment (or backend/.env)."""

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BACKEND_DIR / "data"
load_dotenv(BACKEND_DIR / ".env")

RADIUS_M = 1500


def _env(name: str, default: str = "") -> str:
    # Treat "NAME=" in .env the same as an unset variable.
    return os.getenv(name, "").strip() or default


@dataclass(frozen=True)
class Settings:
    tomtom_api_key: str = field(default_factory=lambda: _env("TOMTOM_API_KEY"), repr=False)
    contact: str = field(default_factory=lambda: _env("CONTACT"))
    allowed_origins: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            o.strip().rstrip("/")
            for o in _env("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
            if o.strip()
        )
    )
    tomtom_daily_limit: int = field(default_factory=lambda: int(_env("TOMTOM_DAILY_LIMIT", "600")))
    search_daily_limit: int = field(default_factory=lambda: int(_env("SEARCH_DAILY_LIMIT", "600")))
    cache_ttl: int = field(default_factory=lambda: int(_env("CACHE_TTL_SECONDS", "1200")))
    districts_url: str = field(
        default_factory=lambda: _env(
            "DISTRICTS_GEOJSON_URL",
            "https://cdn.jsdelivr.net/gh/udit-001/india-maps-data@2884453/geojson/india.geojson",
        )
    )
    overpass_url: str = field(
        default_factory=lambda: _env("OVERPASS_URL", "https://overpass-api.de/api/interpreter")
    )
    nominatim_url: str = field(
        default_factory=lambda: _env("NOMINATIM_URL", "https://nominatim.openstreetmap.org/search")
    )

    photon_url: str = field(
        default_factory=lambda: _env("PHOTON_URL", "https://photon.komoot.io/api/")
    )

    @property
    def user_agent(self) -> str:
        return f"CrowdFinder/1.0 ({self.contact or 'contact not configured'})"
