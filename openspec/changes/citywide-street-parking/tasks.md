# Tasks

## 1. Durable storage (API)

- [x] 1.1 Add `better-sqlite3` to `@freepark/api`, create the database module (WAL, `busy_timeout`, numbered start-up migrations, `meta` table) for the D3 schema; verify a Vitest suite opens a temp database twice concurrently, migrates idempotently and reads `meta.schema_version`.
- [x] 1.2 Re-implement `Repository` on SQLite with the same method signatures plus `ignored` views, zone `street_id`, street upsert by slug (accent/case-insensitive) and street cleanup when its last zone goes; verify the existing repository tests pass unchanged and new tests cover street slugs, cascades and cleanup.
- [x] 1.3 Make `FrameStore` use persistent `DATA_DIR` sub-folders (`frames`, `exemplars`, `candidates`) and skip pruning frames referenced by `zone_results`; verify storage tests cover protected frames and path traversal.
- [x] 1.4 Add `zone_results`, `camera_status`, `detections` and `seq`/`config_version`/`heartbeat` accessors; verify unit tests that every result write increments `seq` and that rows survive reopening the database.
- [x] 1.5 Update `config.ts` with `ADMIN_TOKEN` (≥ 32 chars or unset), `REPLICATE_API_TOKEN`, `MAX_PREDICTIONS_PER_HOUR`, `ACTIVE_POLL_SECONDS`, `IDLE_POLL_SECONDS`, `SOURCE_MAX_REQUESTS_PER_SECOND`, `RESULT_FRESH_SECONDS`, `RESULT_EXPIRE_SECONDS`, `CANDIDATE_MAX_PER_CAMERA`, `WORKER_HEARTBEAT_MAX_AGE_SECONDS`; document them in `.env.example`; verify config tests cover defaults, bounds and an invalid short admin token.

## 2. Worker process and city scheduler

- [x] 2.1 Add a process-wide token bucket for source requests and make `CameraMonitor` take a delay function (active/idle + existing backoff), a jittered first poll and a status writer instead of socket emit; verify fake-clock tests for the rate cap, interval switching and existing latest-wins/backoff behaviour.
- [x] 2.2 Implement `CityScheduler`: load catalogue cameras plus cameras with views, add/remove monitors on catalogue refresh, fall back to cameras with views when the catalogue is down, reclassify active/idle on `config_version` change; verify tests with a mocked catalogue covering all three cases.
- [x] 2.3 Implement the rolling detection budget (`tryAcquire`, usage counts, 48 h pruning) and a disabled-detection mode when no token is configured; verify tests for the hourly window and the disabled state.
- [x] 2.4 Add `src/worker.ts` (build + `start` script `start:worker`) wiring database, vision pool, scheduler, heartbeat every 5 s and graceful shutdown on SIGTERM; verify a smoke test starts the worker with `DETECTOR=fake` and mocked fetch, sees a heartbeat and stops cleanly.

## 3. Viewpoint-gated analysis and candidates

- [x] 3.1 Reorder `Analyzer.analyze` per D5 (quality → match incl. ignored → no match/ignored/no zones/budget exits → detect → zones → write `zone_results` with frame ID → learn exemplar) and write `camera_status`; verify pipeline tests that unknown, ignored, zone-less and budget-exhausted images request no detection and leave `zone_results` untouched.
- [x] 3.2 Implement candidate recording with grouping via `matchPair`, newest-image replacement, sighting counts, LRU cap and cache rebuild on start; verify tests using the existing frame fixtures for two sightings of one viewpoint and eviction at the cap.
- [x] 3.3 Keep `Smoother` per zone in the worker and reset a zone's history and length samples when its geometry changes via `config_version`; verify the alternating-viewpoint scenario (A, B, A → free after the second A) and the zone-edit reset in tests.
- [x] 3.4 Record `last_matched_at` per camera and view; verify a test that a camera showing only unknown viewpoints keeps its previous `last_matched_at`.

## 4. Streets, freshness and public API

- [x] 4.1 Implement pure street-summary functions (fresh/stale/expired per result, street status `free`/`full`/`stale`/`no_data`, counts, newest time, approximate coordinates from camera catalogue positions); verify table-driven unit tests for every spec scenario in `street-availability`.
- [x] 4.2 Add `GET /api/streets` and `GET /api/streets/:id` (frame URL of the result's own frame, polygons, freshness, `404`); verify Fastify inject tests including the "camera rotated after the result" scenario.
- [x] 4.3 Replace the WebSocket handler: snapshot on open, `street` diffs from a 1 s `seq` poll plus a 5 s freshness re-evaluation, `health` messages, ignore client messages except `ping`; verify WebSocket tests for snapshot, a new free result, a fresh→stale transition and an ignored legacy `subscribe`.
- [x] 4.4 Extend `GET /api/health` with worker liveness, monitored/offline cameras, detection enabled and hourly usage; verify tests for a stale heartbeat reported as down.
- [x] 4.5 Remove `sessions.ts`, `routes/state.ts`, `WatchManager`, `X-Client-Id` handling and the public probe/view/zone routes; make `server.ts` API-only; verify `/api/state` returns `404`, the API suite passes and `npm run typecheck -w @freepark/api` is clean.
- [x] 4.6 Update `apps/api/README.md` with the new REST/WebSocket contract and the two-process model; verify every documented route exists in the route tests.

## 5. Admin API

- [x] 5.1 Add the `/api/admin` prefix with the bearer-token `preHandler` (digest + `timingSafeEqual`, 404 when unset, per-IP failure limit → 429, `trustProxy`, redacted logs); verify tests for missing, wrong, correct and rate-limited tokens and that the token never appears in logs.
- [x] 5.2 Move probe, views, reference and zones handlers under `/api/admin`, add the required street name (≤ 80 chars) to zone create/update, bump `config_version` on every change; verify tests for zone validation and that a saved zone is used on the next analysed image.
- [x] 5.3 Add `GET /api/admin/cameras` and `/cameras/:id` (online, newest image, status, view/zone/candidate counts, `last_matched_at`); verify inject tests against seeded data.
- [x] 5.4 Add candidate list, promote (new view from candidate image) and ignore endpoints; verify tests that an ignored viewpoint creates no candidates or detections afterwards.
- [x] 5.5 Add `GET /api/admin/export` and `POST /api/admin/import` accepting both the new format and the previous browser snapshot (zones default to a street named after the zone; reject orphans, duplicates, non-Vigo IDs atomically); verify tests with a fixture exported from the current web app.
- [x] 5.6 Add `GET /api/admin/usage`, `GET /api/admin/streets/suggest?q=` and admin reanalyse via a request row picked up by the worker; verify inject tests.

## 6. Web foundation

- [x] 6.1 Add `shared/lib/router.ts` (typed routes `/`, `/app`, `/app/streets/:id`, `/admin`, `/admin/cameras/:id`, `pushState`/`popstate`, link helper) and switch `App.tsx` to it with the admin page lazy-loaded; verify router unit tests and that `vite build` emits a separate admin chunk.
- [x] 6.2 Simplify `WsClient` to connect/parse/reconnect without topics; verify the existing reconnect tests adapted and a test that no subscribe message is sent.
- [x] 6.3 Add `entities/street` (types, REST client, Zustand store applying `streets`/`street`/`health` messages); verify store tests for snapshot, diff and resync after reconnect.
- [x] 6.4 Add a one-time legacy cleanup on load (watchlist, zones, per-camera alerts, stored Replicate key, IndexedDB database) and remove `browserState.ts`, `entities/replicate-key`, `features/manage-replicate-key`, public `add-camera`, `rename-camera`, `remove-camera`, `toggle-camera-alerts`, `DataControl` and the old dashboard; verify a cleanup test, `npm run typecheck -w @freepark/web` and `npm run lint` pass.
- [x] 6.5 Confirm nginx serves `index.html` for `/app/*` and `/admin/*` and add the fallback if missing; verify with `docker compose up` that a direct load of `/app/streets/x` returns the app.

## 7. Public home and street page

- [x] 7.1 Build `pages/home` with `widgets/street-list`: free streets by count, de-emphasised others, age per street, stale marking, animated counts, connection indicator, empty and worker-down states, distance ordering when location is granted (reuse `add-camera/model/geo.ts` logic); verify component tests for each `street-dashboard` scenario.
- [x] 7.2 Build `pages/street` with `widgets/street-cameras`: per camera viewpoint the analysed image with `ParkingOverlay` free (green) and occupied (red) polygons, spaces, capture age, stale badge, not-found state and back link; verify component tests including direct navigation by URL.
- [x] 7.3 Update landing copy and call to action (no Replicate key, streets at a glance, link to `/app`); verify the landing test asserts the new CTA target and that no copy mentions a personal key.
- [x] 7.4 Check both pages at 360 px width in the browser preview (no horizontal scroll, single tap target per street); verify with a screenshot at the mobile preset.

## 8. Street alerts

- [x] 8.1 Implement `features/follow-street`: followed set in `localStorage`, follow buttons on home and street page, pruning of streets that disappear, first-follow explanation; verify tests for persistence and pruning.
- [x] 8.2 Implement transition detection (non-`free` → `free`, including across reconnect snapshots), per-street cooldown, in-app toast, browser notification when permitted, permission-denied message and optional sound reusing `notifications.ts`/`chime.ts`; verify tests for every `street-alerts` scenario with fake timers.

## 9. Admin web

- [x] 9.1 Build the admin token screen (token kept in `sessionStorage`, logout, 401/429 handling) and an admin HTTP client; verify component tests for login, wrong token and logout.
- [x] 9.2 Build the camera overview (status, counts, candidates, "not matched recently" flag) and camera page with the newest image; verify component tests against mocked admin responses.
- [x] 9.3 Wire `features/manage-views` and `features/edit-zones` to the admin client and add the street field with suggestions to `ZoneForm`; verify the existing editor tests pass with the admin client and a new test requires a street.
- [x] 9.4 Build the candidates panel (image, sightings, promote with name, ignore), the import/export controls and the usage panel; verify component tests for promote, ignore and a rejected import.

## 10. Deployment and documentation

- [x] 10.1 Update the API Dockerfile (`/data` owned by `node`, `DATA_DIR=/data`, worker health script) and Compose files (`worker` service, `freepark_data` volume, new env vars, no `/tmp/freepark`); verify `docker compose up --build` starts `api`, `worker` and `web` healthy with `DETECTOR=fake`.
- [x] 10.2 Update `README.md` and `DEPLOY.md` (public service model, admin token, server Replicate key and budget, migration steps from `design.md`, server must stay in Spain); verify the documented commands run as written.

## 11. Integration checks

- [ ] 11.1 With `DETECTOR=fake` and fixture-backed mocked sources, run API + worker + web locally: import a legacy snapshot in `/admin`, assign streets, and confirm the home lists a free street live and its street page shows the green stretch; capture screenshots.
- [ ] 11.2 Against the real Vigo source and a real Replicate token on the Spanish server, watch for 30 minutes: detections stay within budget, unknown viewpoints create candidates without detections, a rotating camera's results go stale and return, and `/api/health` reports the worker up.
- [x] 11.3 Run `npm run typecheck`, `npm test`, `npm run lint` and `npm run build` at the repository root; verify all pass.

## Workflow follow-up

- Commit or archive `refactor-fastify-vigo` and decide how to archive `add-street-parking-detection` given the requirements this change supersedes (see `proposal.md`), before archiving this change.
- Archive this change after review and verify the archived specs.
