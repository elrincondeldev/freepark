# Design

## Context

See `proposal.md` for motivation and `specs/vigo-camera-catalog/spec.md` for the externally visible Vigo-only contract. The current API is a single-process FastAPI application with in-memory per-browser repositories, temporary on-disk JPEGs, watch-driven polling and key-specific monitors. CPU-bound OpenCV/NumPy work is moved to threads; Replicate calls are asynchronous and globally bounded. The React application owns durable snapshots and reference images and restores them with `X-Client-Id`.

The Node service must retain those ownership and concurrency boundaries. Existing browsers may contain custom-source IDs, other-city views and `sourceUrl` fields, so migration includes filtering persisted data as well as rejecting it at the API boundary.

## Goals / Non-Goals

**Goals:**

- Run the complete API on Node.js 22+ and TypeScript with no Python process, virtualenv or native OpenCV installation.
- Preserve existing REST resources, JSON field names, status codes, WebSocket message ordering, temporary-session semantics and analysis behaviour.
- Keep HTTP and WebSocket work responsive while ORB extraction, matching and quality assessment run on CPU.
- Make official Vigo URLs the only possible upstream frame sources.
- Produce repeatable npm builds and a self-contained production container.

**Non-Goals:**

- No distributed session store, multi-worker session sharing or durable server-side database.
- No bit-for-bit numerical equivalence between native OpenCV and OpenCV.js; behavioural thresholds and API results are the compatibility boundary.
- No backwards compatibility for arbitrary source URLs, custom `c_*` IDs or non-Vigo catalogue entries.
- No redesign of the detection model, zone geometry or user interface beyond removing unsupported choices.

## Decisions

### 1. Use a TypeScript npm workspace with Fastify 5

`apps/api` becomes `@freepark/api`, an ESM package with `src/server.ts` as the production entry point and `src/app.ts` exposing `buildApp()` for tests. Fastify 5 provides routing and lifecycle hooks; `@fastify/cors` and `@fastify/websocket` provide the existing cross-origin and `/ws` behaviour. `tsx` runs development, `tsc` emits `dist/`, and Vitest replaces pytest. Node.js 22 is the minimum and Docker baseline.

The root workspace list includes both `apps/api` and `apps/web`. Root `dev:api`, `test`, `lint`, `typecheck` and `build` call workspace scripts only; Python and `uv` commands disappear.

**Alternative considered:** keeping FastAPI behind Fastify or spawning Python vision workers was rejected because it retains the dual runtime and deployment burden the refactor is intended to remove.

### 2. Preserve HTTP and WebSocket contracts explicitly

Route modules mirror the current resources: health, catalogue, cameras, views, zones and state. TypeBox/JSON Schema definitions validate params, queries, headers and bodies before handlers. Domain objects use TypeScript interfaces; serializers retain snake_case in state snapshots and camelCase in live messages exactly where the current API does.

A small `HttpError` and central Fastify error handler map domain failures to the existing `400`, `404`, `409`, `422`, `500` and `502` responses with FastAPI-compatible `{"detail": ...}` bodies. Validation errors also use `detail`, allowing the existing web `request()` helper to remain unchanged. JPEG responses set `Content-Type: image/jpeg`, immutable caching and support conditional streaming from disk without exposing arbitrary paths.

The WebSocket adapter preserves subscription replacement, the 24-camera limit, invalid-entry filtering, token/client validation, `subscribed` acknowledgement followed by replay, and disconnect cleanup. Monitor broadcasts remain sequential per monitor so a `frame` message precedes its `analysis` message.

**Alternative considered:** adopting Fastify's default error envelope was rejected because it would silently break user-facing API errors in the current frontend.

### 3. Make Vigo-only ingestion structural, not just a UI filter

A single camera-ID module accepts only `/^\d{1,3}$/`, pads to at least two digits, and parses official Vigo camera URLs. It exports no custom-ID or arbitrary-source normalization functions. The source fetcher constructs URLs from a fixed official origin and path; `SOURCE_URL_TEMPLATE` is removed as a configurable escape hatch. Redirects are not followed to other hosts, and response size, timeout and JPEG checks remain enforced.

The catalogue contains one static Vigo descriptor and one JSON loader for `datos.vigo.org`, retaining the six-hour cache, stale-on-refresh-failure behaviour, deduplication and bounded responses. Other-city loaders and `POST /api/cameras/sources` are deleted. Every route and subscription normalizes IDs before repository or filesystem access.

**Alternative considered:** retaining generic source code but hiding it in the UI was rejected because unsupported cameras would still be reachable through the API.

### 4. Retain service boundaries and backpressure with async Node primitives

`Services`, `Repository`, `FrameStore`, `SourceFetcher`, `WatchManager`, `CameraMonitor`, `Analyzer` and `ViewRegistry` become focused TypeScript modules with their current responsibilities. A `SessionManager` owns per-client repositories/stores and the five-minute idle expiry. In-memory maps need no mutex on the event loop; multi-step filesystem and vision operations remain asynchronous.

Each monitor has a polling loop and a latest-wins analysis queue with one analysis in flight. `AbortController` and cancellable timers replace task cancellation for polling; requeue/fresh semantics and replay state remain unchanged. A promise-based semaphore bounds Replicate predictions globally. Sharp performs asynchronous JPEG decode/resize where native OpenCV operations are not required.

Fastify `onClose` stops accepting work, aborts monitors, clears expiry timers, closes sockets and terminates vision workers. The service remains single-process because browser sessions are in memory.

### 5. Run OpenCV.js vision in bounded worker threads

`@techstark/opencv-js` supplies the existing ORB descriptors, Hamming k-NN matching, CLAHE, Sobel/erosion and RANSAC homography operations. Its WASM files are packaged locally; there is no CDN or system OpenCV dependency. Sharp converts JPEG input to grayscale raw pixels and handles detector upscaling.

A small worker pool (one worker by default, configurable only in code/test options) prevents synchronous WASM calls from blocking Fastify. RPC operations use plain structured-clone data:

- `describe(jpeg)` returns width, height, quality metrics and serializable ORB features.
- `match(exemplarFeatures, frameFeatures)` returns good-match count, inliers and a nine-number homography.
- Feature descriptors use typed arrays; exemplar features remain cached as plain data in each `ViewRegistry`.

Small matrix operations (3×3 inverse/multiply, determinant and homography application), plausibility checks and normalized-coordinate conversion live in TypeScript. Every OpenCV `Mat`, vector and matcher result is released in `finally` blocks. Worker errors become analysis-unavailable/invalid-image results rather than unhandled rejections.

**Alternatives considered:** `opencv4nodejs` requires fragile native compilation and incompatible OpenCV builds; running OpenCV.js on the main thread would stall all sockets and requests during matching.

### 6. Port numerical and detector behaviour without a general array framework

Geometry, interval merging, polyline projection, free-bin runs, spacing fits, median/linear fitting and temporal smoothing are implemented with typed arrays and small TypeScript helpers. Port the Python tests first as characterization tests so rounding, tie-breaking, sample limits and confirmation streaks remain stable.

The official Replicate Node client is created per caller token. Existing model template parsing, data-URI construction, output parsers, duplicate suppression, confidence/area filters, retry-after handling, disabled/fake detectors and cached detections per frame are retained. Hashing and frame IDs use `node:crypto`; atomic writes use temporary names plus rename.

Existing JPEG and JSON fixtures remain usable. Real-scene tests assert accepted/rejected views, quality categories and occupancy outcomes with the configured thresholds rather than exact native-OpenCV descriptor counts.

### 7. Remove unsupported browser state at both storage and snapshot boundaries

The web camera-ID parser mirrors numeric-only API rules. Zustand persistence version is incremented and migration canonicalizes valid Vigo IDs, removes invalid/custom/other-city entries and drops `sourceUrl`. Subscription code also filters defensively.

Snapshot restore/import filters the whole object graph: views for unsupported cameras are removed, followed by their exemplars, zones, samples and watchlist entries. Valid Vigo views keep their IDs and references. Manual-add copy accepts only Vigo IDs/official links. The finder loads only Vigo, removes road/city fallback messaging and source-registration calls, while retaining text search, favourites, geolocation and live previews.

### 8. Test through Fastify and real sockets, not framework-specific mocks

Unit suites cover IDs, catalogue parsing/cache, configuration, geometry, occupancy, detection parsing/retry, repository, frames, quality and homography plausibility. Fastify `inject()` covers REST status codes, schemas, headers and error envelopes without opening ports. WebSocket tests start the app on an ephemeral port and use `ws` clients to verify subscription, replay, isolation and shutdown.

Monitor tests use fake clocks and injected fetch/detector implementations. Vision tests run the actual worker against current fixtures; external Vigo and Replicate calls are never required by the default suite. A smoke script checks `GET /api/health` in the production container.

### 9. Build a multi-stage Node production image

The API Dockerfile uses `node:22-bookworm-slim`: install the locked workspace dependencies, compile TypeScript, prune development dependencies and run the unprivileged `node` user with `NODE_ENV=production` and `DATA_DIR=/tmp/freepark`. The command is `node apps/api/dist/server.js`; the healthcheck uses Node `fetch`.

Compose ports, environment names (except source/custom-only settings), web/nginx/Caddy proxy paths and the single API instance remain unchanged. Documentation uses npm commands and explains the Vigo-only breaking changes and legacy-state cleanup.

## Risks / Trade-offs

- [OpenCV.js produces different ORB/RANSAC values from native OpenCV] → Port characterization fixtures, compare outcomes across rotations/lighting, and tune only implementation-sensitive tolerances if evidence shows a regression; do not change product algorithms opportunistically.
- [WASM allocations leak or workers consume excessive memory] → Bound the pool/queue, release every native wrapper in `finally`, include repeated-matching memory tests and terminate workers on shutdown.
- [CPU jobs still create latency under many cameras] → Preserve one analysis per monitor, latest-wins frame replacement and bounded worker execution; document the existing single-instance capacity boundary.
- [Fastify validation or errors differ subtly from FastAPI] → Use route contract tests with the old expected statuses and `detail` bodies, including malformed snapshots and invalid keys.
- [Legacy local snapshots contain unsupported object graphs] → Filter views and all dependent records before restore/import, and test mixed Vigo/custom snapshots.
- [Replicate SDK timeout/retry semantics differ] → Wrap calls with explicit abort/deadline handling and port rate-limit tests using injected responses and fake clocks.
- [Rollback after deployment sees filtered browser state] → This is an intentional one-way removal of unsupported cameras; valid Vigo data remains compatible with the previous API. Roll back by redeploying the previous image and root workspace files.

## Migration Plan

1. Add the Node workspace and characterization tests alongside the Python implementation; compare REST/WebSocket contracts and numerical fixtures.
2. Switch root development/test/build commands and the API container to Fastify after the Node suite passes.
3. Apply frontend storage/snapshot migration and Vigo-only finder changes in the same release as the API to avoid unsupported requests.
4. Delete Python source, locks, caches and tooling only after parity checks pass. Keep reusable JPEG/JSON fixtures and valid Vigo temporary frames; unsupported stored camera directories are ignored and may be removed with the temporary data directory.
5. Deploy one API instance, run container health and a Vigo subscribe/frame/analyse smoke test with the fake detector, then test an official Vigo image without requiring a Replicate key.
6. Roll back application images/source together if necessary. No server database migration is involved; removal of non-Vigo browser selections is intentional and not reversible.

## Open Questions

_None._
