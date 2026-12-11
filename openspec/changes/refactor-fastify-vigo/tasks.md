# Tasks

## 1. Node API workspace and test foundation

- [x] 1.1 Create `apps/api/package.json`, TypeScript/Vitest/ESLint configuration and `src`/`tests` structure using Node 22+, ESM, Fastify 5, TypeBox, Sharp, OpenCV.js and Replicate; run `npm install` and verify the root lockfile includes both workspaces.
- [x] 1.2 Add API scripts for `dev`, `build`, `typecheck`, `lint` and `test`, and verify `npm run typecheck -w @freepark/api` and an initial `npm run test -w @freepark/api` smoke test pass.
- [x] 1.3 Port environment parsing and defaults to a validated TypeScript settings module with numeric-only Vigo source constants; verify configuration tests cover blank values, numeric bounds, masks, CORS and detector options.

## 2. Vigo sources, catalogue and temporary storage

- [x] 2.1 Port camera ID/input parsing without custom IDs or arbitrary URLs; verify unit tests cover zero-padding, official URLs, malformed IDs, external hosts, credentials and missing query IDs.
- [x] 2.2 Implement the fixed-origin Vigo source fetcher with conditional requests, SHA-256 deduplication, timeouts, response limits, JPEG validation and safe redirect handling; verify mocked-fetch tests prove no non-Vigo URL can be requested.
- [x] 2.3 Replace the multi-city catalogue with the Vigo descriptor and official JSON loader while retaining cache/stale behavior; verify tests return exactly Vigo, canonical entries, `404` for other cities and `502` for unavailable listings.
- [x] 2.4 Port the in-memory repository and atomic frame/exemplar store, including snapshot restore, retention and path validation; verify repository/filesystem tests cover cascades, duplicate/orphan records, traversal attempts and pruning.

## 3. Vision, detection and occupancy modules

- [x] 3.1 Implement the worker-thread RPC pool and Sharp grayscale decoding with deterministic startup/shutdown; verify concurrent jobs do not run on Fastify's event loop and worker failure/close tests leave no pending promises.
- [x] 3.2 Port quality assessment, ORB feature extraction, Hamming matching, RANSAC homographies, matrix helpers and plausibility checks using OpenCV.js; verify existing image fixtures pass quality/view-matching tests and repeated operations release native objects.
- [x] 3.3 Port `ViewRegistry`, exemplar caching/learning and reference recapture; verify tests cover invalidation, unknown views, lighting exemplars, zone realignment and deletion.
- [x] 3.4 Port Replicate, disabled and fake detectors with resizing, output parsers, filters, duplicate suppression, concurrency limits, timeouts and rate-limit retries; verify unit tests require no external Replicate calls.
- [x] 3.5 Port polyline geometry, vehicle assignment, perspective spacing, free-space polygons and temporal smoothing; verify the Python characterization cases and real-scene JSON expectations pass in Vitest.

## 4. Monitoring and analysis pipeline

- [x] 4.1 Port `CameraMonitor` with polling, exponential backoff, online/offline events, latest-wins analysis and fresh requeue behavior; verify fake-clock tests cover deduplication, skipped intermediate frames, failures and cancellation.
- [x] 4.2 Port `WatchManager` and per-client session lifecycle, including key/client isolation, replay, reference counts and five-minute expiry; verify tests cover subscribe replacement, disconnect, requeue and cleanup.
- [x] 4.3 Port `Analyzer` with quality → view → detection → zones sequencing and cached detections; verify pipeline tests preserve every status, nullable field, zone assignment, availability total and no-extra-prediction behavior.

## 5. Fastify REST and WebSocket API

- [x] 5.1 Implement `buildApp()`, service lifecycle, CORS, FastAPI-compatible `detail` errors, JSON schemas and graceful shutdown; verify injected health, CORS, malformed-request and close tests pass.
- [x] 5.2 Implement health/catalogue/camera routes, official-only probes, immutable JPEG responses and reanalysis without `POST /api/cameras/sources`; verify route tests cover all old success/error contracts and `404` for custom source registration.
- [x] 5.3 Implement views, zones and state routes with browser-client isolation and exact snapshot serialization; verify injected tests cover CRUD, validation, reference images, status/restore/export and reanalysis triggers.
- [x] 5.4 Implement `/ws` subscriptions and broadcasts with numeric-ID filtering and ordered replay; verify real-socket tests cover acknowledgement, invalid lists/keys/client IDs, frame-before-analysis ordering, isolation and disconnect shutdown.

## 6. Vigo-only frontend migration

- [x] 6.1 Mirror numeric-only camera parsing in the web app, remove custom `sourceUrl` behavior and add a persisted-store migration that canonicalizes Vigo IDs and discards unsupported entries; verify unit tests load mixed legacy watchlists safely.
- [x] 6.2 Filter unsupported views and dependent exemplars/zones/samples during browser restore/import and defensively filter subscriptions; verify browser-state and live-update tests retain valid Vigo object graphs unchanged.
- [x] 6.3 Simplify catalogue loading and the finder/manual-add UI to Vigo-only search and copy, removing road fallbacks and source registration; verify updated component tests cover search, favourites, geolocation, official-link addition and external-link rejection.
- [x] 6.4 Update affected frontend mocks, factories and architecture tests; verify `npm run test -w @freepark/web`, `npm run typecheck -w @freepark/web` and `npm run lint -w @freepark/web` pass.

## 7. Remove Python and update delivery assets

- [x] 7.1 After all Node parity tests pass, delete Python application/tests/tooling, `pyproject.toml`, `uv.lock`, Python cache configuration and obsolete source/custom-camera code while retaining reusable fixtures; verify repository searches find no FastAPI/Uvicorn/uv runtime references.
- [x] 7.2 Update root workspaces/scripts and regenerate the npm lockfile; verify a clean `npm ci` followed by root `typecheck`, `test`, `lint` and `build` commands uses only Node tooling.
- [x] 7.3 Replace the API Dockerfile with a multi-stage Node 22 build, unprivileged runtime and Node healthcheck, and align Compose/ignore files; verify `docker compose build api` and a container health smoke test pass.
- [x] 7.4 Rewrite API/root/deployment documentation and `.env.example` for npm/Fastify and Vigo-only behavior, including breaking legacy-state cleanup; verify all documented install, dev, test and Docker commands match actual scripts.

## 8. End-to-end verification

- [x] 8.1 Run the complete clean-room checks (`npm ci`, typecheck, lint, tests and production builds) and verify there are no Python runtime dependencies or external network calls in the default test suite.
- [x] 8.2 Run the Compose stack with `DETECTOR=fake`, subscribe to a valid Vigo ID, and verify health, catalogue, WebSocket subscription, source status and graceful shutdown; confirm mixed legacy IDs are ignored and no external camera host is contacted.
- [x] 8.3 Perform one opt-in live Vigo probe without a Replicate key and verify a decodable official frame plus `analysis_disabled`; record the result without making live access a requirement for the automated suite.
