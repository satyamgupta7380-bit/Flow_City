# Indore Urban Mobility Intelligence

## Run and configure

Start FlowCity as described in [README](README.md). The local server currently uses [port 31495](http://127.0.0.1:31495). After a restart on Windows set `$env:PORT='31495'` before `npm.cmd start` to keep the same address. See [Vehicle Detection](VEHICLE_DETECTION.md) for the private FastAPI process.

[city.json](city.json) supplies shared defaults. Only these six settings can override them in the server .env. Restart both services after changing them. Express serves the public settings through /city-config.js. FastAPI reads the same JSON and environment values. Changing the deployment city would also require matching new geography and a database migration.

| Setting | Default |
|---|---|
| CITY_NAME | Indore |
| CITY_STATE | Madhya Pradesh |
| CITY_COUNTRY | IN |
| MAP_CENTER | 22.7196,75.8577 |
| MAP_ZOOM | 12 |
| MAP_BOUNDS | 22.60,75.70,22.85,76.00 in south, west, north, east order |

The center and rectangle are the requested application defaults. They are approximate service bounds. The map can pan beyond the rectangle. **Recenter to Indore** returns to these defaults. Route fit and trip navigation have separate controls. The original GPS reading still supplies SOS and trip position. Google Places uses a rectangular restriction and country filter. Google Routes receives known landmark points or qualified addresses checked at the returned endpoints. TomTom search and geocoding use the same bounds. The incident feed uses west, south, east, north order. The five monitored routes use real endpoints from the catalogue.

## Master data and evidence

The [coordinate register](OSM_SOURCES.md) links every record to its OpenStreetMap object and gives the actual name, coordinates and method. The [OSM France Madhya Pradesh extract](https://download.openstreetmap.fr/extracts/asia/india/) downloaded on 17 December 2026 matched the published MD5 93358c5854bc184a116c48bbad92a7fc. Rajwada and Vijay Nagar Square use Nominatim's named highway results. Other points use an OSM node or the first recorded vertex on an OSM way. Building outlines and road vertices are approximate routing anchors. Always check hospital access locally. A listed hospital has no guaranteed emergency availability.

The catalogue contains 22 junctions and area anchors, 10 named roads and 10 hospitals. Airport Road and Super Corridor have both an area role and a road role. There are 40 distinct named destinations. Twenty corridors support video uploads. The five monitored traffic pairs are Rajwada to Vijay Nagar Square, Palasia Square to LIG Square, Bhawarkuan Square to Rajwada, Geeta Bhawan Square to Palasia Square and Radisson Square to Khajrana Square. Keeping five live queries per refresh limits provider usage. Camera rows are upload sources attached to the first point of the corridor. They do not assert that physical cameras exist.

**Unverified examples** include Regal Square, Rau Circle, Sapna Sangeeta Square, Chhoti Gwaltoli, the exact Super Corridor entry, Mhow-Neemuch Road and Index Medical. Sapna Sangeeta Road, Teen Imli Flyover and Super Corridor are recorded by their mapped feature types. The mapped CHL CBCC Cancer Centre and Apollo Hospital are listed under their actual OSM names. The main CHL Hospital and Apollo Rajshree identities were not independently established. No substitute coordinate was guessed.

Run `npm.cmd run seed:city` to repeat the SQLite seed. This upserts city_locations and inserts missing upload sources. Existing camera edits and counts are preserved. The application also seeds a fresh database at startup. The one-time migration backed up and removed 190 old samples (180 in the first backup and 10 subsequently written before the previous process stopped), one upload source with two jobs and two count records, and four matching Supabase corridor reviews. It left profiles, user rides, teams, phone numbers, incidents, and auth grants intact. The seed does not delete arbitrary data in another deployment.

### Optional geography rebuild

The checked-in files are sufficient for normal use. To refresh geometry in a working copy, install osmium, scipy and python-dotenv in a separate Python environment and obtain the Madhya Pradesh OSM PBF. Review any changed OSM objects before applying a new seed.

```powershell
python extract-osm.py madhya_pradesh-latest.osm.pbf vehicle-data/osm-data.jsonl
node seed-osm.mjs vehicle-data/osm-data.jsonl
python build-demo-roads.py vehicle-data/osm-data.jsonl
npm.cmd run seed:city
npm.cmd run build
```

The rebuild retains the two reviewed Nominatim points in indore.json. To update them, pass a second input file to seed-osm.mjs containing one JSON array per line with the query string and its Nominatim jsonv2 result array. Use bounded Indian queries with the configured view box and verify the highway IDs. Map data and derived road geometry © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.

## Traffic, demos and predictions

Real traffic comes from provider responses. Existing Google and TomTom credentials remain server-side. With no map keys, the sample traffic workflow retains normal authentication when Supabase is configured. Explicit local DEMO_MODE=true uses the original isolated demo login. Both display **DEMO DATA**. The 780 offline destination pairs use an undirected road graph and three illustrative weighting profiles. They omit driving restrictions, use snapped endpoints, and simulate travel times, alerts and scores. They are for demonstrations only. The sample YOLO highway video has no verified Indore location.

The prediction model uses an illustrative weekday profile plus current congestion. The UI label is **Prototype mode, limited Indore data**. Current Indore observations accumulate in SQLite during active city refreshes. Historical analytics can use them. This does not automatically train the predictor. Demo traffic is excluded from persistent live samples.

## Verification and file map

- Configuration, deployment and public metadata — city.json, location.mjs, .env.example, compose.yaml, Dockerfile, .dockerignore, index.html, public/manifest.webmanifest.json and vehicle_ai.py.
- Catalogue and demo — indore.json, locations.mjs, seed-city.mjs, seed-osm.mjs, extract-osm.py, build-demo-roads.py, demo-roads.json, demo-routes.mjs, public/streets.svg and package.json.
- Live traffic and persistence — engine.mjs, server.mjs, providers.mjs, mobility.mjs and vehicles.mjs.
- Interface — Auth.jsx, Dashboard.jsx, Map.jsx, src.jsx, style.css, city.css and authority.css. Old place photography and previews were archived outside the project.
- Documentation and evidence — README.md, INDORE.md, OSM_SOURCES.md, VEHICLE_DETECTION.md, previews/customer-city.jpg, previews/authority-city.jpg and the refreshed video detection previews.
- Tests — test.mjs, city.test-browser.mjs, authority.test-browser.mjs, map-resize.test-browser.mjs and vehicles.test.mjs. Also run smoke.mjs and vehicle.test-browser.mjs.

Run `npm.cmd test` for local tests. Run `node --env-file=.env city.test-browser.mjs` with Chrome for live maps, search, routing and nearby services. This uses local auth fixtures for both roles and an isolated test database. Live provider calls may incur charges. The browser test disables GPS to check city defaults. The GPS regression suite uses simulated positions and mocked emergency calls. No real SOS or team message is sent.

The production build and 10 automated tests passed. Chrome verified the customer and authority map views, panning and reset, provider route responses, hospital catalogue, and all 13 authority sections at desktop and mobile sizes. Map resize, GPS, SOS mocks, incident workflow, and the separate YOLO CPU upload tests passed. The live provider run returned three Google alternatives for Rajwada to Vijay Nagar Square. Provider results change over time. No browser console errors were observed in the city test. The existing TEAM_SMS_JSON server setting failed JSON parsing, so the environment-based team directory is unavailable. No changes were made to messaging credentials. The application still checks dashboard-saved team contacts separately. The build has non-blocking warnings for the server-supplied city config script, Lucide directives and the chart bundle size.

