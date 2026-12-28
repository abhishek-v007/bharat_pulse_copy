# CrowdFinder by Gen2

Pick any district in India, search a locality or click the map, and get a 0 to 100 estimate of how
busy the surrounding 1.5 km is right now.

The score is a proxy built from traffic, mapped places and population. It does not count people.

## Folder structure

```
bharatpulse/
├── render.yaml                     Render setup for the API
├── backend/
│   ├── main.py                     FastAPI app and endpoints
│   ├── requirements.txt            Needed to run
│   ├── requirements-dev.txt        Adds pytest
│   ├── requirements-data.txt       Adds rasterio, for the baseline script only
│   ├── .env.example
│   ├── bharatpulse/
│   │   ├── config.py               Settings
│   │   ├── cache.py                20-minute cache, merges simultaneous requests
│   │   ├── boundaries.py           District polygons and point lookup
│   │   ├── baseline.py             Population and night-light baseline
│   │   ├── scoring.py              Formula, weights and bands
│   │   ├── sources.py              TomTom, Overpass, Nominatim and Photon clients
│   │   └── history.py              Past live scores and saved typical patterns
│   ├── data/sample_districts.geojson
│   ├── scripts/
│   │   ├── fetch_boundaries.py     Downloads all district polygons
│   │   └── build_baseline.py       Builds district baselines from satellite rasters
│   └── tests/
└── frontend/
    ├── package.json, vite.config.js, vercel.json, index.html, .env.example
    └── src/
        ├── App.jsx, api.js, density.js, index.css, main.jsx
        └── components/             MapView, Sidebar, Combobox, LocalitySearch,
                                    ScoreScale, TypicalBusy, Icon
```

## Run it locally

You need Python 3.11 or newer and Node 20.19 or newer.

### 1. Get the free keys

| Key | Where | Without it |
|---|---|---|
| TomTom | Sign up at https://developer.tomtom.com and copy the key from your dashboard. No card. | Every score is a baseline estimate |

Suggestions while typing use the same TomTom key, up to `SEARCH_DAILY_LIMIT` a day, then fall back to
the free Photon server. The map uses OpenFreeMap, which needs no key.

### 2. Start the API

```bash
cd backend
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                 # Windows: copy .env.example .env
```

Open `.env` and fill in `TOMTOM_API_KEY` and `CONTACT` (an email or project URL). OpenStreetMap
services can refuse clients that do not identify themselves.

```bash
python -m scripts.fetch_boundaries   # prints how many districts it saved
uvicorn main:app --reload
```

API docs: http://localhost:8000/docs

### 3. Start the frontend

In a second terminal:

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:5173.

### 4. Run the tests

```bash
cd backend
pip install -r requirements-dev.txt
pytest
```

The tests fake every external service, so they use no quota.

## Better baselines (recommended, once)

Out of the box the baseline is the state's average density from Census 2011, so every district in a
state gets the same figure. This script replaces it with a WorldPop 2020 average for each district:

```bash
cd backend
pip install -r requirements-data.txt
python -m scripts.build_baseline
```

If the download address has moved, get the India 1 km density GeoTIFF from
https://hub.worldpop.org/geodata/summary?id=41746 and pass it with `--worldpop file.tif`.

**Night lights (optional).** Run this in the Google Earth Engine code editor, download the file, and
rerun the script with `--viirs viirs_india.tif`:

```js
var india = ee.FeatureCollection('USDOS/LSIB_SIMPLE/2017')
  .filter(ee.Filter.eq('country_co', 'IN')).geometry().bounds();
var lights = ee.ImageCollection('NOAA/VIIRS/DNB/MONTHLY_V1/VCMSLCFG')
  .filterDate('2025-01-01', '2026-01-01').select('avg_rad').median().max(0);
Export.image.toDrive({image: lights.clip(india), description: 'viirs_india',
  region: india, scale: 1000, maxPixels: 1e10});
```

Commit `data/district_baseline.csv` and `data/india_districts.geojson` together, because the
baseline rows use ids made from that boundary file. `render.yaml` does not run `fetch_boundaries`,
which would overwrite the committed file.

## Deploy for ₹0

**API on Render**

1. Push this folder to a GitHub repository.
2. In Render, choose New, then Blueprint, and select the repository. It reads `render.yaml`.
3. Enter `TOMTOM_API_KEY` and `CONTACT`. Leave `ALLOWED_ORIGINS` until the frontend has a URL.
4. Open `https://YOUR-API.onrender.com/api/health`. `districts` should be in the hundreds and
   `live_traffic` should be `true`.

**Frontend on Vercel**

1. Import the same repository and set Root Directory to `frontend`.
2. Add `VITE_API_BASE_URL` = `https://YOUR-API.onrender.com`.
3. Deploy, then copy the site URL into `ALLOWED_ORIGINS` on Render, with no trailing slash.

On Render's free plan the API sleeps after 15 idle minutes and takes about a minute to wake. Its disk
is temporary, so the monthly averages and saved typical patterns are lost on each sleep or deploy. To keep it, replace
`history.py` with a hosted Postgres table.

## API

| Endpoint | Returns | Uses external quota |
|---|---|---|
| `GET /api/districts` | States with their districts | No |
| `GET /api/districts/{id}/boundary` | One polygon with its baseline | No |
| `GET /api/analyze?lat=&lon=&district=` | Score, breakdown, places | Yes, unless cached |
| `GET /api/search?q=&district=` | Matching localities | Yes, unless cached |
| `GET /api/history?lat=&lon=` | Average live score by hour, for this month and for the last three, IST | No |
| `GET /api/typical?lat=&lon=&day=` | Usual score in two-hour slots for a weekday (0 is Monday) | 9 or more TomTom calls, then saved for the month |
| `GET /api/health` | Status and which data is loaded | No |

## How the score works

| Layer | Live | No traffic data | How it is scored |
|---|---|---|---|
| Traffic | 45% | 0% | `clamp((freeFlow - current) / freeFlow × 100 × 1.4, 0, 100)` |
| Places | 30% | 40% | Station 5, mall or market 4, shop, office or similar 1. `100 × √(points / 600)` |
| Baseline | 25% | 60% | Density on a log scale from 10 to 20,000 per sq km. With night lights: 70/30 |

Bands: Low below 25, Moderate from 25, High from 50, Peak Surge from 75. Those are the API values.
The app shows them as Quiet, Moderate, Busy and Packed (`frontend/src/density.js`).

The 600-point ceiling, the density range and the band limits are judgement calls. Check them against
places you know, then adjust `backend/bharatpulse/scoring.py`.

If Overpass fails, its weight is shared among the remaining layers and the panel says so. Results
with a failed source are kept for 60 seconds, not 20 minutes.

**Known blind spots.** Roadworks raise the score without a crowd. Pedestrian-only bazaars, night
events and festivals may not show. OpenStreetMap maps cities more fully than small towns.

## Free limits

- **Automatic checks.** Places in `backend/data/tracked_places.json` get one live check in each two-hour slot from
  6 am to midnight IST, while the API is running. Each place uses up to 9 traffic calls a day, or 18 if checks fail.
  Use the coordinates the app shows, to 3 decimals, because averages belong to that exact spot. The limit is 20 places.
- **Month comparison.** This uses only live checks made at the same spot, which are kept for 125 days. Months
  before the app was in use stay empty. TomTom sells past data as Traffic Stats, which needs its own access.
- **Typical busyness.** Each new place and weekday uses at least 9 TomTom Routing calls. These charts pause at
  70% of the daily limit so live scores keep working. The pattern is weekly, not specific to a month.
- **TomTom.** The app stops at 600 calls per UTC day (`TOMTOM_DAILY_LIMIT`) and then shows baseline
  scores. TomTom's older pricing page says 2,500 free requests a day; its newer one lists 20,000 a
  month for this endpoint. If your dashboard shows the higher limit, raise the setting. The count is
  held in memory and restarts with the server.
- **Overpass.** A shared volunteer service. The app keeps place data for a day and runs two queries
  at a time.
- **Nominatim.** One request a second, and search-as-you-type is forbidden. That is why locality
  search waits for the Search button.

## Boundary data

The default file is https://github.com/udit-001/india-maps-data, which has state names and
post-2011 districts but lists no licence. For a clearly licensed option, set
`DISTRICTS_GEOJSON_URL=geoboundaries` to use geoBoundaries (736 districts, ODbL).

To use DataMeet (https://github.com/datameet/maps, CC BY 4.0), convert its district shapefile:

```bash
ogr2ogr -f GeoJSON -t_srs EPSG:4326 districts.geojson path/to/districts.shp
python -m scripts.fetch_boundaries districts.geojson
```

Any GeoJSON works if each feature has a district name (`district`, `dtname`, `shapeName`...) and a
state name (`st_nm`, `stname`, `state`...). New districts are created often, so no open file is
guaranteed to be current. Before a public launch, check the outer boundary against the Survey of
India's official map.
