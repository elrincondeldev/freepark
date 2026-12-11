# FreePark API

Node.js 22 / TypeScript service built with Fastify. It watches **every official Vigo traffic
camera**, recognises which saved viewpoint each new image shows, detects vehicles through
Replicate only for viewpoints with zones, and publishes free curb space **by street** to any
visitor. OpenCV.js runs in bounded worker threads; Sharp handles JPEG conversion.

## Two processes, one database

The same build runs as two processes that share `DATA_DIR`:

| Process | Entry | Job |
|---|---|---|
| `api` | `dist/server.js` | Public read-only REST + WebSocket, images, and the token-protected `/api/admin` |
| `worker` | `dist/worker-main.js` | Polls the Vigo catalogue's cameras, analyses images, writes results |

SQLite (`DATA_DIR/freepark.db`, WAL mode) is the only channel between them: the worker writes
zone results, camera status and a heartbeat; the API writes viewpoints, zones and reanalysis
requests and bumps `config_version`, which the worker reads every 2 s. Run one worker.

```bash
npm ci                                   # from the repository root
npm run dev -w @freepark/api             # API on :4000
npm run dev:worker -w @freepark/api      # worker (same .env)
npm test -w @freepark/api                # no live Vigo or Replicate calls
npm run build -w @freepark/api
npm start -w @freepark/api               # after build; and: npm run start:worker -w @freepark/api
```

### Per-image pipeline (worker)

quality → viewpoint match (including ignored viewpoints) → **stop** if unknown (image becomes
a candidate for the admin), ignored, without zones, or the hourly detection budget is spent →
vehicle detection → zone evaluation → write `zone_results` with the frame ID → learn exemplar.
Unknown viewpoints never cost a detection. Zone history is kept per zone, so a camera that
turns away and back keeps confirming spaces; editing a zone resets its history.

Cameras with zones are polled every `ACTIVE_POLL_SECONDS`, the rest every `IDLE_POLL_SECONDS`
(so the admin sees current images and candidates). All requests to Vigo share one token bucket
(`SOURCE_MAX_REQUESTS_PER_SECOND`). If the catalogue cannot be loaded, cameras with viewpoints
are still monitored.

## Configuration

See [`../../.env.example`](../../.env.example).

| Variable | Default | Meaning |
|---|---|---|
| `API_HOST` / `API_PORT` | `0.0.0.0` / `4000` | Listen address |
| `CORS_ORIGIN` | `http://localhost:5173` | Comma-separated allowed origins |
| `DATA_DIR` | `./data` (`/data` in Docker) | SQLite database, frames, exemplars, candidates |
| `ADMIN_TOKEN` | unset | Bearer token for `/api/admin` (≥ 32 chars). Unset: admin returns `404` |
| `REPLICATE_API_TOKEN` | unset | Server token for detection. Unset: `analysis_disabled` |
| `MAX_PREDICTIONS_PER_HOUR` | `300` | Rolling cap on detections (`budget_exhausted` beyond it) |
| `ACTIVE_POLL_SECONDS` / `IDLE_POLL_SECONDS` | `10` / `120` | Poll intervals (old `POLL_INTERVAL_SECONDS` sets the active one) |
| `SOURCE_MAX_REQUESTS_PER_SECOND` | `2` | Global rate to `camaras.vigo.org` |
| `RESULT_FRESH_SECONDS` / `RESULT_EXPIRE_SECONDS` | `240` / `900` | Result freshness: fresh → stale → no data |
| `CANDIDATE_MAX_PER_CAMERA` | `6` | Unknown-viewpoint images kept per camera |
| `WORKER_HEARTBEAT_MAX_AGE_SECONDS` | `30` | Heartbeat age after which the worker counts as down |
| `MAX_BACKOFF_SECONDS` / `OFFLINE_AFTER_FAILURES` | `60` / `3` | Source failure policy |
| `FRAME_RETENTION` | `20` | Frames kept per camera (frames of published results are never pruned) |
| `DETECTOR` | `replicate` | `replicate` or deterministic `fake` |
| `REPLICATE_MODEL` | pinned Grounding DINO | `owner/name:version` |
| `REPLICATE_INPUT_TEMPLATE` / `REPLICATE_OUTPUT_FORMAT` | Grounding DINO | Model input and parser |
| `REPLICATE_TIMEOUT_SECONDS` / `MAX_CONCURRENT_PREDICTIONS` | `90` / `4` | Prediction limits |
| `DETECTION_UPSCALE` / `DETECTION_MIN_CONFIDENCE` / `DETECTION_MAX_BOX_AREA` | `3` / `0.15` / `0.2` | Detection tuning |
| `FAKE_DETECTIONS_FILE` | – | JSON fixture for `DETECTOR=fake` |
| `VIEW_MASK` | `0,0,1,0.09` | Timestamp banner excluded from vision |
| `VIEW_MIN_INLIERS` / `VIEW_MAX_EXEMPLARS` | `25` / `5` | View acceptance and learning |
| `BLUR_THRESHOLD` / `DARK_THRESHOLD` | `1` / `25` | Frame quality limits |
| `AVAILABLE_CONFIRM_FRAMES` / `GAP_MARGIN` | `2` / `1.15` | Occupancy smoothing and space size |

Tokens are read from the environment only; they are never logged, stored or returned.

## Public REST (no authentication, read-only)

| Method & path | Response |
|---|---|
| `GET /api/health` | `{status, worker:{up,lastHeartbeat}, cameras:{monitored,offline}, detection:{enabled,usedLastHour,budgetPerHour}}` |
| `GET /api/streets` | `{streets:[{id,name,lat,lon,freeSpaces,status,updatedAt,cameras}], generatedAt}` |
| `GET /api/streets/{id}` | `{street, entries:[{cameraId,cameraName,viewId,viewName,frameId,frameUrl,capturedAt,freshness,freeSpaces,zones:[{zoneId,name,spaces,available:[{polygon,spaces}],occupied:[{polygon}]}]}]}`; `404` if unknown |
| `GET /api/catalog/cities` | The Vigo city descriptor |
| `GET /api/catalog/cities/vigo/cameras` | Official camera list (cached six hours) |
| `GET /api/cameras/{id}/frames/{frameId}.jpg` | Immutable JPEG; `404` if pruned |
| `GET /api/views/{viewId}/reference.jpg` | Reference image of a viewpoint |
| `GET /api/candidates/{id}.jpg` | Latest image of an unknown-viewpoint candidate |

A street's status is `free` (fresh results with ≥ 1 space), `full` (fresh results, no space),
`stale` (only stale results) or `no_data`. Only fresh results count towards `freeSpaces`.
`frameUrl` is always the image the result was computed from, never a newer image of the
camera. Polygons are normalised `[x,y]` pairs in `[0,1]`. Errors use `{"detail": ...}`.

## WebSocket `/ws`

No subscription is needed. On connect the server sends
`{"type":"streets","streets":[...],"health":{...},"generatedAt":"..."}`; afterwards
`{"type":"street","street":{...}}` whenever one street's count, status or time changes
(including fresh → stale), `{"type":"streets",...}` when streets are added or removed, and
`{"type":"health","health":{...}}` when health changes. `{"type":"ping"}` (or `ping`) gets
`{"type":"pong"}`; any other client message is ignored.

## Admin REST (`Authorization: Bearer <ADMIN_TOKEN>`)

All under `/api/admin`. Wrong or missing token: `401`; ten failures from one address within
15 minutes: `429`. Every change bumps `config_version` so the worker reloads.

| Method & path | Behaviour |
|---|---|
| `GET /session` | `{ok:true}` — token check |
| `GET /cameras`, `GET /cameras/{id}` | `{id,name,lat,lon,online,status,reason,viewId,lastFrameId,lastFrameUrl,lastCapturedAt,lastMatchedAt,views,zones,candidates}` (list wrapped in `{cameras}`) |
| `GET /cameras/{id}/probe` | Fetch and store the current image: `{cameraId,frameId,capturedAt,url}` |
| `POST /cameras/{id}/reanalyze?fresh=` | Queue a reanalysis for the worker (`202`) |
| `GET/POST /cameras/{id}/views` | List / create a viewpoint from `{frameId,name}` (`201`) |
| `PATCH /views/{id}` | `{name?, ignored?}` |
| `DELETE /views/{id}` | `204` |
| `POST /views/{id}/reference` | Replace the reference image `{frameId}`; zones are realigned when matched |
| `GET/POST /views/{id}/zones` | List / create `{name,street,points,bandNear,bandFar,minGapCars?}` — `street` 1–80 chars, required |
| `PATCH/DELETE /zones/{id}` | Edit (any field, including `street`) / delete |
| `GET /cameras/{id}/candidates` | `{candidates:[{id,cameraId,imageUrl,sightings,firstSeen,lastSeen}]}` |
| `POST /candidates/{id}/promote` | `{name}` → new viewpoint from the candidate image (`201`) |
| `POST /candidates/{id}/ignore` | New ignored viewpoint: recognised, never analysed (`201`) |
| `DELETE /candidates/{id}` | `204` |
| `GET /streets/suggest?q=` | `{streets:[{id,name}]}` |
| `GET /usage` | `{lastHour,last24h,budgetPerHour,perCamera:[{cameraId,count}]}` |
| `GET /export` | Full configuration with base64 reference images |
| `POST /import` | Replace the configuration (`{views,zones}`); accepts this export and the old browser snapshot, whose zones join a street named after the zone. Invalid input changes nothing (`400`) |

Street names that differ only in case or accents share one street (`gran-via` for "Gran Vía"
and "gran via"); a street disappears with its last zone. The removed session-era endpoints
(`/api/state`, `/api/cameras/probe`, public view/zone routes, `X-Client-Id`) return `404`.
