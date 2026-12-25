"""Download district boundaries to data/india_districts.geojson.

    python -m scripts.fetch_boundaries              # configured URL, then geoBoundaries
    python -m scripts.fetch_boundaries my.geojson   # import a file you already have
"""

import json
import sys
from collections import Counter

from bharatpulse.boundaries import LOCAL_FILE, download, normalise
from bharatpulse.config import Settings


def main() -> None:
    if len(sys.argv) > 1:
        with open(sys.argv[1], encoding="utf-8") as f:
            collection, source = normalise(json.load(f)), sys.argv[1]
        if not collection["features"]:
            sys.exit("No features with both a district and a state name. See README.")
    else:
        try:
            collection, source = download(Settings())
        except RuntimeError as exc:
            sys.exit(f"{exc}. Check your connection, or pass a local GeoJSON file.")

    LOCAL_FILE.write_text(json.dumps(collection, separators=(",", ":")), encoding="utf-8")
    states = Counter(f["properties"]["state"] for f in collection["features"])
    print(f"Saved {sum(states.values())} districts in {len(states)} states/UTs from {source}")


if __name__ == "__main__":
    main()
