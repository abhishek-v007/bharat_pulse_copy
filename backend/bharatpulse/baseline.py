"""District baseline: how populated (and lit) a district is on an ordinary day.

Best available source wins:
  1. data/district_baseline.csv, built from WorldPop (and VIIRS) rasters by
     scripts/build_baseline.py
  2. State average density, Census 2011 (approximate, bundled below)
  3. National average, Census 2011
"""

import csv
import re
from pathlib import Path

from .scoring import baseline_score

NATIONAL_DENSITY = 382

# People per sq km, Census 2011. States formed or redrawn since 2011 are
# approximated on their present area.
STATE_DENSITY = {
    "Andaman and Nicobar Islands": 46, "Andhra Pradesh": 304, "Arunachal Pradesh": 17,
    "Assam": 398, "Bihar": 1106, "Chandigarh": 9258, "Chhattisgarh": 189,
    "Dadra and Nagar Haveli and Daman and Diu": 970, "Delhi": 11320, "Goa": 394,
    "Gujarat": 308, "Haryana": 573, "Himachal Pradesh": 123, "Jammu and Kashmir": 290,
    "Jharkhand": 414, "Karnataka": 319, "Kerala": 860, "Ladakh": 5, "Lakshadweep": 2149,
    "Madhya Pradesh": 236, "Maharashtra": 365, "Manipur": 128, "Meghalaya": 132,
    "Mizoram": 52, "Nagaland": 119, "Odisha": 270, "Puducherry": 2547, "Punjab": 551,
    "Rajasthan": 200, "Sikkim": 86, "Tamil Nadu": 555, "Telangana": 312, "Tripura": 350,
    "Uttar Pradesh": 829, "Uttarakhand": 189, "West Bengal": 1028,
}

_ALIASES = {
    "nctofdelhi": "Delhi", "delhinct": "Delhi", "newdelhi": "Delhi", "orissa": "Odisha",
    "uttaranchal": "Uttarakhand", "pondicherry": "Puducherry",
    "andamanandnicobar": "Andaman and Nicobar Islands",
    "andamanandnicobarisland": "Andaman and Nicobar Islands",
    "dadraandnagarhaveli": "Dadra and Nagar Haveli and Daman and Diu",
    "damananddiu": "Dadra and Nagar Haveli and Daman and Diu",
    "dadranagarhavelianddamandiu": "Dadra and Nagar Haveli and Daman and Diu",
}


def _key(name: str) -> str:
    return re.sub(r"[^a-z]", "", name.lower().replace("&", "and"))


_CANONICAL = {_key(s): s for s in STATE_DENSITY} | _ALIASES


def canonical_state(name: str) -> str:
    """Map spelling variants between datasets to one official name."""
    return _CANONICAL.get(_key(name), name.strip().title() if name.isupper() else name.strip())


class Baselines:
    def __init__(self, csv_path: Path):
        self._rows: dict[str, dict] = {}
        if csv_path.exists():
            with csv_path.open(encoding="utf-8", newline="") as f:
                for row in csv.DictReader(f):
                    self._rows[row["district_id"]] = {
                        "density": float(row["population_density"]),
                        "radiance": float(row["radiance"]) if row.get("radiance") else None,
                    }

    def __len__(self) -> int:
        return len(self._rows)

    def lookup(self, district_id: str | None, state: str | None) -> dict:
        radiance = None
        if district_id in self._rows:
            density, radiance = self._rows[district_id].values()
            source = "satellite_district"
            label = "WorldPop 2020 district average"
            if radiance is not None:
                label += " and VIIRS night lights"
        elif state in STATE_DENSITY:
            density, source = STATE_DENSITY[state], "census_state"
            label = f"Census 2011 average for {state}"
        else:
            density, source = NATIONAL_DENSITY, "census_national"
            label = "Census 2011 average for India"
        return {
            "population_density": round(density, 1),
            "radiance": radiance,
            "source": source,
            "source_label": label,
            "score": round(baseline_score(density, radiance), 1),
        }
