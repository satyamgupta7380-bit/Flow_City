# FlowCity vehicle detection

Sign in with an approved Authority account and open **Vehicle Detection → Analyse a recording**. Choose a junction and road, drop a recording or use the file picker, then click **Analyse video**. The recording list lets you reopen results and scrub annotated key frames. **Uploaded / Sample Video** always describes a recording, even if you choose a real junction. The junction is supplied by the operator.

## Local setup (PowerShell)

This workspace already has the model, sample and server token. For a fresh checkout use Node 24+ and Python 3.11–3.13. Follow README for the app configuration and authority approval. From the repo root run

```powershell
npm.cmd ci
npm.cmd run build
python -m venv .venv-yolo
.\.venv-yolo\Scripts\python.exe -m pip install -r requirements.txt
New-Item -ItemType Directory -Force vehicle-data
curl.exe -fL https://github.com/ultralytics/assets/releases/download/v8.3.0/yolov8n.pt -o vehicle-data/yolov8n.pt
curl.exe -fL https://media.roboflow.com/supervision/video-examples/vehicles.mp4 -o vehicle-data/traffic.mp4
```

Only load trusted weights. If the server token field is empty, generate a shared token locally without printing it. Run once with both services stopped and a single blank VEHICLE_API_TOKEN line in .env.

```powershell
node -e "const fs=require('fs'),s=fs.readFileSync('.env','utf8');fs.writeFileSync('.env',s.replace(/^VEHICLE_API_TOKEN=$/m,'VEHICLE_API_TOKEN='+require('crypto').randomBytes(32).toString('hex')))"
```

Start one worker in terminal 1. On this already configured machine, plain `python` works in place of the virtual environment executable.

```powershell
.\.venv-yolo\Scripts\python.exe -m uvicorn vehicle_ai:app --host 127.0.0.1 --port 8150 --workers 1
```

In terminal 2, use the same port override as the running instance. Open [FlowCity](http://127.0.0.1:31495).

```powershell
$env:PORT='31495'
npm.cmd start
```

For this port use VEHICLE_CALLBACK_URL=http://127.0.0.1:31495/api/vehicle-events. Set APP_URL to the matching origin if used. The template defaults to port 3000. Restart both processes after editing settings.

## Server-only settings

Keep values in .env. Never prefix them with VITE_. Leave the AI port private.

| Variable | Default or use |
|---|---|
| FASTAPI_URL | http://127.0.0.1:8150 |
| VEHICLE_API_TOKEN | Required shared secret for Express and FastAPI |
| YOLO_MODEL_PATH | vehicle-data/yolov8n.pt |
| YOLO_CLASSES | JSON COCO IDs to labels, 2 car, 3 motorcycle, 5 bus, 7 truck. See .env.example |
| YOLO_CONFIDENCE / YOLO_IMAGE_SIZE | 0.30 / 640 |
| YOLO_FRAME_STRIDE / YOLO_MAX_SAMPLES | Every 5 frames, at most 12000 samples per job |
| YOLO_DEVICE | auto selects CUDA if available, otherwise CPU. Optional cuda:0 requires compatible NVIDIA drivers and PyTorch |
| MAX_UPLOAD_MB | 200 MiB per video, images also capped at 12 MiB |
| DENSITY_MODERATE / DENSITY_HEAVY / DENSITY_SEVERE | Inclusive lower bounds 5 / 12 / 25. Below 5 is Low |
| VEHICLE_DATA_DIR / FLOWCITY_DB | vehicle-data / flowcity.sqlite |
| CCTV_STREAM_URLS | Optional exact RTSP or HTTP(S) URLs separated by a pipe. Leave empty without a camera |
| CCTV_INTERVAL_SECONDS / VEHICLE_CALLBACK_URL | 5 seconds, minimum 2. Callback must point at Node /api/vehicle-events |

**Live CCTV requires external CCTV/RTSP setup.** Use only trusted endpoints reachable from FastAPI. Prefer a private relay without embedded credentials. Add the URL to the allowlist on both servers, restart, then use Live CCTV to add a camera, enter the matching URL and start it. SQLite stores a hash reference and the API omits the URL. A failed connection reports failure. Restart streams manually after service restarts. Do not expose camera networks publicly.

## API reference

Express base `/api/admin/vehicle-detection` requires an approved authority session. Use JSON for mutations except uploads. Multipart requests must include `x-flow-upload: 1`.

| Method and suffix | Input or response |
|---|---|
| GET /status | Model readiness, device, limits, junctions and routes |
| GET /cameras, POST /cameras, PUT or DELETE /cameras/:id | Name, sourceType, junctionId, roadSegmentId, optional sourceUrl and location {lat,lng}. Send {} for DELETE |
| POST /video | Multipart file MP4, AVI, MOV or MKV plus junctionId, roadSegmentId, optional cameraId. Returns 202 and job ID |
| POST /frame | Multipart file JPG or PNG. Returns class counts, coordinates and confidence |
| GET /jobs, GET /jobs/:id | Recent jobs, progress, failures, completed tracking summary, samples and annotation frame numbers |
| GET /annotated/:id?frame=35 | JPEG by original frame index from the result |
| POST /stream/start, POST /stream/stop | JSON with cameraId |
| GET /latest | Group via by=cameraId, junctionId or roadSegmentId |
| GET /history | bucket=raw, hour or day. Buckets use India time |
| GET /summary | Totals, active sources, classes, junctions, roads and latest junction density |

Analytics accept sourceType=uploaded_video (default) or live_cctv, inclusive from/to Unix milliseconds, cameraId, junctionId and roadSegmentId. Socket.IO emits vehicle:job-progress and vehicle:counts-updated to approved sessions. Polling handles disconnects.

Private FastAPI base `/vehicle-detection` uses x-vehicle-key. It implements GET /status, POST /video and /frame with multipart file, GET /jobs/{id}, GET /annotated/{id}?frame=n, POST /stream/start with cameraId and sourceUrl and POST /stream/stop with cameraId. The worker posts snapshots or failures to Express POST /api/vehicle-events with the same key.

## Data and interpretation

The existing app uses React JSX, Vite, CSS, Express, Supabase authentication and SQLite. Express creates cameras, vehicle_jobs and vehicle_counts on startup. No separate MongoDB installation or Supabase migration is needed. Demo tests use an in-memory database. Keep the DB and private vehicle-data/jobs together when backing up. Temporary recordings are removed after processing. JSON and up to 21 annotated JPEGs per job remain on disk. There is no automatic retention policy. Restrict access and plan cleanup. Removing a source preserves historical records.

ByteTrack IDs estimate unique vehicles within one video. Class votes resolve inconsistent labels. Occlusion, small objects and sampling can cause missed or duplicated tracks. Upload density uses the busiest sampled frame. Chart time refers to processing time. Repeated uploads count separately. Live totals use recent camera snapshots and trend buckets average sample counts. The single worker accepts five outstanding jobs and processes recordings sequentially. Interrupted inference may require a fresh upload. Codec support depends on OpenCV.

## Optional containers

With Docker Compose installed, download weights first, stop local servers and run `docker compose up --build`. The two CPU services share a private network. Only the app is published on 127.0.0.1:31495. Use the default vehicle-data mount and set APP_URL accordingly. The records volume starts separate from your local SQLite database. Docker was unavailable on the development machine, so only YAML parsing and local builds were verified.

## Tests

With FastAPI running, Chrome installed and the example video downloaded, run from an activated Python environment

```powershell
python -c "import cv2; ok,f=cv2.VideoCapture('vehicle-data/traffic.mp4').read(); assert ok and cv2.imwrite('vehicle-data/traffic.jpg',f)"
npm.cmd test
python vehicle_errors.py
node --env-file=.env vehicles.test.mjs
node --env-file=.env vehicle.test-browser.mjs
node authority.test-browser.mjs
node smoke.mjs
node map-resize.test-browser.mjs
```

The real CPU sample produced 108 sampled frames, 14 tracked vehicles (10 cars, 1 bus, 3 trucks, 0 motorcycles), peak 6 at frame 35 and Moderate density. Reusing the clip for Rajwada and Palasia Square produced 14 each in separate records. This checks aggregation, not accuracy against manual labels. Tests cover permissions, sockets, invalid and oversized media, missing model, unreachable stream callback, stored results, annotated images, browser charts, mobile layout and existing app workflows. No physical camera was used.

## File map

- Inference and dependencies — vehicle_ai.py, requirements.txt
- Backend and integration — vehicles.mjs, server.mjs, package.json, package-lock.json
- Dashboard — Dashboard.jsx, VehicleDetection.jsx, vehicle.css
- Tests — vehicles.test.mjs, vehicle.test-browser.mjs, vehicle_errors.py, authority.test-browser.mjs
- Deployment and docs — Dockerfile, Dockerfile.app, compose.yaml, .dockerignore, .env.example, .gitignore, README.md, VEHICLE_DETECTION.md
- Local-only configuration and assets — .env, vehicle-data/. Browser previews under previews/authority/.

