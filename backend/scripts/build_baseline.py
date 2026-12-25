"""Build data/district_baseline.csv from satellite-derived rasters. Run once.

    pip install -r requirements-data.txt
    python -m scripts.build_baseline
    python -m scripts.build_baseline --worldpop ind_pd_2020_1km.tif --viirs viirs_india.tif

WorldPop (people per sq km, 1 km grid, 2020) downloads automatically. The VIIRS
night-lights file is optional: export it from Google Earth Engine (see README).
"""

import argparse
import csv
from pathlib import Path

import httpx
import numpy as np
import rasterio
from rasterio.mask import mask
from shapely.geometry import mapping

from bharatpulse.boundaries import DistrictIndex
from bharatpulse.config import DATA_DIR, Settings

WORLDPOP_URL = (
    "https://data.worldpop.org/GIS/Population_Density/"
    "Global_2000_2020_1km/2020/IND/ind_pd_2020_1km.tif"
)


def fetch(url: str, target: Path) -> Path:
    if not target.exists():
        print(f"Downloading {url}")
        partial = target.with_suffix(".part")
        with httpx.stream("GET", url, timeout=120, follow_redirects=True) as response:
            response.raise_for_status()
            with partial.open("wb") as f:
                for chunk in response.iter_bytes():
                    f.write(chunk)
        partial.rename(target)
    return target


def zonal_mean(raster, geometry) -> float | None:
    try:
        # all_touched keeps tiny districts from matching zero cells.
        data, _ = mask(raster, [mapping(geometry)], crop=True, all_touched=True, filled=False)
    except ValueError:  # no overlap with the raster
        return None
    values = np.ma.masked_invalid(data[0]).compressed()
    values = values[values >= 0]
    return float(values.mean()) if values.size else None


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--worldpop", type=Path)
    parser.add_argument("--viirs", type=Path)
    args = parser.parse_args()

    index = DistrictIndex.load(Settings())
    if index.is_sample:
        raise SystemExit("Run python -m scripts.fetch_boundaries first.")
    worldpop = args.worldpop or fetch(WORLDPOP_URL, DATA_DIR / "ind_pd_2020_1km.tif")

    rows = []
    with rasterio.open(worldpop) as population:
        for district in index.by_id.values():
            density = zonal_mean(population, district.geometry)
            if density is not None:
                rows.append([district.id, round(density, 2), ""])
    if args.viirs:
        with rasterio.open(args.viirs) as lights:
            for row in rows:
                radiance = zonal_mean(lights, index.by_id[row[0]].geometry)
                row[2] = "" if radiance is None else round(radiance, 3)

    target = DATA_DIR / "district_baseline.csv"
    with target.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["district_id", "population_density", "radiance"])
        writer.writerows(rows)
    print(f"Wrote {len(rows)} of {len(index.by_id)} districts to {target}")


if __name__ == "__main__":
    main()
