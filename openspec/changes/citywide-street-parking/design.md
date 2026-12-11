# Design

## Context

See `proposal.md` for motivation and `specs/` for the required behaviour. Relevant current state (after `refactor-fastify-vigo`, uncommitted at the time of writing):

- One Fastify process (`apps/api/src/server.ts`). Monitoring is created per WebSocket subscription by `WatchManager` (`monitor.ts`), keyed by camera, browser `clientId` and a hash of the viewer's Replicate key, and stops when the browser leaves.
- `Repository` (`repository.ts`) is in memory and restored from browser snapshots per session (`services.ts`, `sessions.ts`, `routes/state.ts`). Exemplars and frames live under `DATA_DIR`, which is `/tmp/freepark` in Docker.
- `Analyzer.analyze` (`analyzer.ts`) runs quality → match → **detect** → zones, i.e. it pays for detection even when the viewpoint is unknown.
- `Smoother` (`occupancy.ts`) keeps confirmation history per zone with a 300 s max age (design D8 of `add-street-parking-detection`), which already survives rotations between viewpoints.
- Reusable as is: `vision/*` (OpenCV.js worker-thread pool, ORB + RANSAC), `occupancy.ts`, `detection.ts` (Replicate adapter, semaphore, retry), `source.ts` (conditional GET, JPEG validation), `catalog.ts`, `camera-ids.ts`, `frames.ts`.
- Web: FSD layout, no router (`isAppPath` switches landing vs dashboard), Zustand stores, `WsClient` with jittered reconnect that re-sends a subscribe message, browser state in `localStorage` + IndexedDB (`shared/api/browserState.ts`).
- Benchmark (`apps/api/docs/model-benchmark.md` in git history): Grounding DINO with query `car`, ×3 upscale, threshold 0.15 → ≈85 % recall on dense curbs, ≈0.1 s GPU per image; source images are 384×216 and refresh about every 70 s; low-credit Replicate accounts are limited to 6 predictions/min.
- Production: one server in Spain (Vigo cameras geo-block foreign IPs), Docker Compose with Caddy → nginx (`web`) → `api`.

## Goals / Non-Goals

**Goals:**
- Monitoring and analysis keep running regardless of visitors, API restarts or traffic spikes.
- Reuse the vision, occupancy and detection code unchanged where possible; change only orchestration, storage and the HTTP surface.
- No new infrastructure beyond a file-based database and a second container from the same image.

**Non-Goals:**
- Horizontal scaling of the API or worker (one instance of each).
- Server-side rendering of annotated JPEGs (the browser overlays polygons, as today).
- Changing detection model, thresholds or gap algorithm.

## Decisions

### D1. Two processes from one image: `api` and `worker`
`apps/api` gains a second entry point, `worker.ts`, built next to `server.ts`. The worker owns polling, the vision pool, detection and writes results; the API owns HTTP/WebSocket, reads results and writes admin configuration. Compose runs both from the same image with different commands.
*Why*: polling ~all cameras plus OpenCV work must not compete with HTTP latency, and an API redeploy or crash must not stop monitoring.
*Alternatives*: keep everything in one process (simpler, but couples availability and CPU); a job queue with Redis/BullMQ (new infrastructure for a single-host app).

### D2. SQLite as the shared state and the only channel between processes
`better-sqlite3` on `DATA_DIR/freepark.db` in WAL mode with `busy_timeout` 5 s. Both processes open it.
- Worker → API: every zone-result write bumps a monotonic `seq`. The API polls `seq > lastSeq` every second, recomputes affected street summaries and broadcasts. A `heartbeat` row is updated every 5 s.
- API → worker: admin writes bump `meta.config_version`. The worker checks it every 2 s and invalidates its viewpoint/zone caches and recomputes each camera's poll class (active/idle).
- Freshness is time-based: the API re-evaluates street summaries every 5 s and broadcasts only diffs, so `fresh → stale → expired` transitions need no worker involvement.
*Why*: one embedded store gives durability and IPC with no extra service; write volume is tiny (a few rows per analysed image).
*Alternatives*: `node:sqlite` (still experimental on Node 22); HTTP/IPC push from worker to API (more failure modes, still needs persistence); Postgres `LISTEN/NOTIFY` (new service).

### D3. Data model
Tables (all timestamps ISO-8601 UTC):
- `streets(id TEXT PK /* slug of name without accents, lowercase */, name)`
- `views(id, camera_id, name, ignored INTEGER, created_at)`, `exemplars(id, view_id, frame_path, is_reference, brightness, ref_homography JSON)`
- `zones(id, view_id, street_id, name, points JSON, band_near, band_far, min_gap_cars, updated_at)`, `length_samples(zone_id PK, samples JSON)`
- `zone_results(zone_id PK, camera_id, view_id, frame_id, captured_at, analysed_at, spaces, available JSON, occupied JSON, seq)`
- `camera_status(camera_id PK, online, status, reason, view_id, last_frame_id, last_captured_at, last_matched_at, updated_at)`
- `candidates(id, camera_id, image_path, sightings, first_seen, last_seen)`
- `detections(id, camera_id, at)` — rolling budget and usage, pruned after 48 h
- `meta(key PK, value)` — `config_version`, `seq`, `heartbeat`, schema version

`Repository` keeps its current method signatures, now backed by SQLite, so `Analyzer`, `ViewRegistry` and the existing view/zone route handlers need minimal changes. Snapshot `export()`/`restore()` stay and power admin import/export. Schema migrations run at start-up from a numbered list in code. Streets are created on demand when a zone references a new slug and deleted when their last zone goes.
Exemplars move to `DATA_DIR/exemplars/{viewId}/`, candidates to `DATA_DIR/candidates/{id}.jpg` (copied, so frame pruning never touches them), frames stay in `DATA_DIR/frames/{cameraId}/`. Pruning skips frame IDs referenced by `zone_results`.

### D4. City scheduler replaces `WatchManager`
A `CityScheduler` in the worker loads the catalogue (existing 6 h cache) plus cameras that have views, and keeps one `CameraMonitor` per camera (existing poll loop + latest-wins analysis slot). Changes to `CameraMonitor`:
- the delay comes from a function: active interval (default 10 s) when the camera has a view with zones, idle interval (default 120 s) otherwise; failures keep the existing exponential backoff;
- every source request first takes a token from a process-wide token bucket (`SOURCE_MAX_REQUESTS_PER_SECOND`, default 2);
- start times are jittered across the first interval so cameras don't fire together;
- `emit` writes `camera_status` instead of broadcasting to sockets.
*Why*: keeps the tested polling/backoff/latest-wins code; the token bucket gives a hard ceiling to what we send to `camaras.vigo.org` whatever the camera count.
*Alternative*: a single round-robin loop over cameras (simpler, but one slow camera delays all others).

### D5. Pipeline order gated by viewpoint
`Analyzer.analyze` becomes: describe → quality (reject: status `low_quality`) → match against all views including ignored ones → no match: `candidates.record()` and status `unknown_view` → ignored view: status `ignored_view` → view without zones: status `view_without_zones` → `budget.tryAcquire()` (none: status `budget_exhausted`) → detect → `evaluateZones` → write `zone_results` for every zone of the view (with this `frame_id`) and length samples → `maybeLearnExemplar`. Only the last branch touches `zone_results`, which is what makes "unknown viewpoints produce no results" hold. The detection cache per camera stays.
`camera_status.last_matched_at` per camera lets the admin overview flag cameras whose configured views have not been seen for a long time (camera re-aimed).

### D6. Candidate grouping
`candidates.record(cameraId, description, jpeg)` compares the image's features with each existing candidate of the camera using `ViewMatcher.matchPair` + `accepts` (same threshold as views). On a match it replaces the stored image and increments `sightings`; otherwise it inserts a new candidate, evicting the least recently seen when `CANDIDATE_MAX_PER_CAMERA` (default 6) is reached. Candidate features are cached in memory per camera and rebuilt from files on worker start. Promote = `ViewRegistry.createView` with the candidate image then delete the candidate; ignore = the same with `ignored = 1`.

### D7. Confirmation and freshness
The existing `Smoother` is kept unchanged in worker memory (per zone, `AVAILABLE_CONFIRM_FRAMES` = 2, max age 300 s). A worker restart loses it, so free space is re-confirmed after a restart; this is conservative and acceptable.
Freshness uses the image capture time: `RESULT_FRESH_SECONDS` default 240 (≈ three source updates at ~70 s) and `RESULT_EXPIRE_SECONDS` default 900. Street summaries are pure functions of `zone_results` and `now`, shared by REST, the WebSocket diff loop and tests.

### D8. Detection owned by the server, bounded by a rolling budget
The server reads `REPLICATE_API_TOKEN`; `DETECTOR=fake` keeps deterministic local development. `budget.tryAcquire()` counts `detections` in the last hour against `MAX_PREDICTIONS_PER_HOUR` (default 300) and inserts a row when it grants. The existing semaphore and `Retry-After` handling stay. Default 300/h fits the 6/min low-credit limit; operators with ≥ US$5 credit can raise it.
*Alternatives*: self-hosted model (rejected by the user; YOLO-World scored ≈5 % recall in the benchmark, Grounding DINO on CPU is too slow for city-wide cadence).

### D9. HTTP surface
- Public: `GET /api/health` (adds `worker`, `cameras`, `detection`), `GET /api/streets`, `GET /api/streets/:id`, `GET /api/cameras/:id/frames/:frameId.jpg` (unchanged; frames are public camera images), WebSocket `/ws`.
- WebSocket: on open send `{type:"streets", streets, health}`; then `{type:"street", street}` diffs and `{type:"health", ...}` on change; client messages other than `{"type":"ping"}` are ignored. No subscription, key or client ID.
- Admin, all under `/api/admin` behind one `preHandler`: `GET cameras`, `GET cameras/:id`, existing probe/views/zones/reference/reanalyse handlers moved under the prefix, `GET cameras/:id/candidates`, `POST candidates/:id/promote`, `POST candidates/:id/ignore`, `GET streets/suggest?q=`, `GET export`, `POST import`, `GET usage`. Reanalyse sends a request row the worker picks up with the config-version check.
- Removed: `/api/state*`, `X-Client-Id` handling, `sessions.ts`, legacy subscribe handling, public `/api/cameras/probe` and view/zone routes.

### D10. Admin authentication
`ADMIN_TOKEN` (≥ 32 chars, validated at start-up; unset → admin routes return 404). The `preHandler` compares SHA-256 digests with `crypto.timingSafeEqual`. Failed attempts are counted per client IP in memory (10 per 15 min → 429); Fastify `trustProxy` is enabled for the nginx/Caddy chain. Logs redact the `authorization` header. The web admin keeps the token in `sessionStorage` and sends `Authorization: Bearer`.
*Alternative*: HTTP basic auth at Caddy (no app changes, but no clean logout or per-route rules, and the local dev setup would differ).

### D11. Web routing and structure
A tiny router in `shared/lib/router.ts` (`history.pushState` + `popstate`, typed route table) — no new dependency. Routes: `/` landing, `/app` home, `/app/streets/:id` street page, `/admin` and `/admin/cameras/:id`. nginx already falls back to `index.html` for unknown paths (verify in task). The admin page is loaded with `React.lazy` so the public bundle does not include the zone editor.
New slices: `entities/street` (types, REST client, Zustand store fed by `/ws`), `features/follow-street` (followed set in `localStorage`, transition detection, cooldown — adapted from `availability-alerts`, reusing `shared/lib/notifications.ts` and `chime.ts`), `pages/home`, `pages/street`, `pages/admin`, `widgets/street-list`, `widgets/street-cameras`. The street page reuses `entities/feed` `FeedViewport`/`ParkingOverlay` fed from the street detail instead of live frame messages. Admin reuses `features/edit-zones` and `features/manage-views` with an admin HTTP client and a new street field in `ZoneForm`.
`WsClient` loses topics/subscribe; it just connects, parses and reconnects.
On first load the web app deletes legacy browser data (watchlist, zones, alert settings, stored Replicate key, IndexedDB database) — this also stops keeping viewer API keys in storage.

### D12. Deployment
Compose: `api` (`node apps/api/dist/server.js`) and `worker` (`node apps/api/dist/worker.js`) from the API image, both mounting a named volume `freepark_data` at `/data` (`DATA_DIR=/data`; the Dockerfile creates `/data` owned by `node`). The worker healthcheck runs a small script that checks the heartbeat age in SQLite. `.env` gains `ADMIN_TOKEN`, `REPLICATE_API_TOKEN`, `MAX_PREDICTIONS_PER_HOUR`, `ACTIVE_POLL_SECONDS`, `IDLE_POLL_SECONDS`, `SOURCE_MAX_REQUESTS_PER_SECOND`, `RESULT_FRESH_SECONDS`, `RESULT_EXPIRE_SECONDS`, `CANDIDATE_MAX_PER_CAMERA`. Caddy is unchanged.

## Risks / Trade-offs

- [Two writers on SQLite] → WAL, short transactions, `busy_timeout`; the API writes only on admin actions.
- [≈85 % recall means a missed car can look like a free space] → two-frame confirmation per viewpoint, zones drawn on the near curb only, freshness shown everywhere, stale data never counted.
- [Cameras re-aimed permanently leave configured views unmatched] → candidates queue, `last_matched_at` flag in the admin overview.
- [Operator cost runaway] → detection only for configured viewpoints, hourly budget, usage page.
- [Publisher rate limits or blocks the server] → global token bucket, conditional GETs, idle interval for unconfigured cameras, existing backoff; server stays in Spain.
- [Admin token leak] → HTTPS only via Caddy, `sessionStorage`, failure rate limit, rotate by changing `.env` and restarting.
- [Empty app at launch until zones exist] → import of the previous browser export; clear empty state on the home.
- [Worker restart loses confirmation history] → accepted; spaces reappear after one more image of each viewpoint.

## Migration Plan

1. Before deploying, export data from the current app (**Data → Export**) in the browser that holds the drawn zones.
2. Set `ADMIN_TOKEN` and `REPLICATE_API_TOKEN` in the server `.env`; deploy the new images (`api`, `worker`, `web`) with the `freepark_data` volume.
3. Open `/admin`, import the exported file, and assign a street to each imported zone (they default to the zone name).
4. Check `GET /api/health` (worker up, detection enabled) and that the home lists the streets.
5. Rollback: redeploy the previous image tags. The new volume is ignored by the old version; browser data was already removed by the new web app, so users of the old version would start empty — keep the export from step 1.

## Open Questions

- Final values for `RESULT_FRESH_SECONDS`, `ACTIVE_POLL_SECONDS` and `MAX_PREDICTIONS_PER_HOUR` once real cadence and cost are observed for a week (configuration only).
- Number of cameras in the official catalogue that actually show curbs worth configuring (affects only how many zones get drawn, not the design).
