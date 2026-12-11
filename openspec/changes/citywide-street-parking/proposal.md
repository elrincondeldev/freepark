# Proposal

## Why

FreePark is currently a personal tool: each visitor must pick cameras, draw curb zones in their own browser and paste their own Replicate key before anything works, and nothing is monitored once the tab closes. Drivers in Vigo need the opposite: open the app and, at a glance, see which streets have a free space right now, then confirm it on the analysed camera image. That requires the server to own monitoring, viewpoints, zones and detection for the whole city, and to keep working when cameras rotate between viewpoints at random.

## What Changes

- Add a background **worker process**, separate from the HTTP API, that continuously monitors every camera in the official Vigo catalogue with polite, rate-limited conditional polling, and analyses only new images.
- Reorder analysis so it is **gated by viewpoint**: quality check → viewpoint recognition → detection only when the recognised viewpoint has zones. Images of unknown viewpoints are never published as results and are queued as candidates for an administrator; no detection is paid for them.
- Keep the per-zone confirmation history per viewpoint (existing behaviour), and add result **freshness**: each zone result is `fresh`, then `stale`, then expires, so a camera that rotated away never shows outdated free spaces as current.
- **Persist** viewpoints, reference/exemplar images, zones, learned spacing and latest results on the server (SQLite plus files on a persistent volume) instead of the browser.
- Introduce **streets**: every zone is assigned to a named street; availability is aggregated per street across cameras and viewpoints.
- Add a **public read-only API**: street list, street detail with the analysed frame and free/occupied polygons, and a WebSocket that pushes street updates without any subscription payload.
- Add a **protected admin area** (single `ADMIN_TOKEN`) to manage viewpoints and zones per camera, review and promote unknown-viewpoint candidates, import a snapshot exported from the previous browser-based version, and see detector usage.
- Use a **server-owned Replicate key** (Grounding DINO, current default) with an hourly prediction budget; when the budget is exhausted, results go stale instead of failing.
- Replace the dashboard with a **public street home**: streets with free spaces first, freshness shown, live updates; a **street page** shows each camera's latest analysed image with free space in green.
- Replace per-camera alerts with **per-street alerts**: follow streets and get a browser notification and optional sound while the app is open.
- **BREAKING**: remove the per-browser mode — camera watchlist, add/rename/remove camera on the public site, browser-stored views/zones (localStorage/IndexedDB), browser session restore (`GET/POST /api/state`, `X-Client-Id`), viewer Replicate keys, WebSocket `subscribe` with cameras/keys, and the Data export/import menu.
- **BREAKING**: view, zone, probe and reanalyse endpoints move under `/api/admin/*` and require the admin token.

## Capabilities

### New Capabilities

- `citywide-frame-monitoring`: Server-side worker that monitors every official Vigo camera, polls politely, stores frames, enforces the detection budget and reports its health.
- `viewpoint-aware-analysis`: Per-image pipeline that rejects poor frames, recognises the viewpoint, analyses only configured viewpoints, queues unknown viewpoints and confirms free space over consecutive frames.
- `street-availability`: Street model, aggregation of zone results per street, result freshness, and the public read-only REST and WebSocket contract.
- `parking-administration`: Token-protected management of viewpoints, zones and their streets, the unknown-viewpoint queue, legacy snapshot import and usage reporting.
- `street-dashboard`: Public web experience — street home, street page with the analysed image, live updates and mobile layout.
- `street-alerts`: Following streets and being notified in the browser when a followed street gains free space.

### Modified Capabilities

_None in `openspec/specs/` (no specs have been archived yet)._ This change supersedes these requirements from the unarchived change `add-street-parking-detection`: `frame-ingestion` "Watch-driven monitoring"; all of `camera-management`; `parking-zones` "Zones belong to each browser"; `availability-notifications` "Per-camera notification toggle"; `live-parking-dashboard` "Empty state" and "Focus view". Archive that change without those requirements, or archive it first and reconcile, before archiving this one.

## Impact

- **API** (`apps/api/src`): new `worker.ts` entry point and scheduler; `services.ts`, `monitor.ts` (`WatchManager`), `sessions.ts`, `routes/state.ts` and the browser-subscription WebSocket are replaced; `analyzer.ts` pipeline order changes; `repository.ts` becomes SQLite-backed; `frames.ts` stores exemplars durably; new `streets`, `publications`, `candidates` and `admin` modules and routes. `vision/*`, `occupancy.ts`, `detection.ts`, `source.ts`, `catalog.ts` and `camera-ids.ts` are reused.
- **Web** (`apps/web/src`): new `pages/home`, `pages/street`, `pages/admin`; `features/edit-zones` and `features/manage-views` move behind admin; `features/availability-alerts` becomes street-based; `entities/camera` watchlist, `entities/replicate-key`, `features/add-camera` (public), `features/manage-replicate-key`, `rename-camera`, `remove-camera`, `toggle-camera-alerts`, `shared/api/browserState.ts` and `widgets/app-header/ui/DataControl.tsx` are removed or reduced.
- **Dependencies**: `better-sqlite3` (API). No new web dependency.
- **Deployment**: Compose gains a `worker` service from the same image; API and worker share a persistent named volume instead of `/tmp/freepark`; new env vars `ADMIN_TOKEN`, `REPLICATE_API_TOKEN`, `MAX_PREDICTIONS_PER_HOUR`, poll and freshness settings. The server must stay in Spain (Vigo cameras geo-block foreign IPs).
- **Cost**: Replicate is billed to the operator, bounded by the hourly budget and by analysing only configured viewpoints.
- **Out of scope**: user accounts, multiple admins or roles, other cities, a self-hosted detection model, push notifications with the app closed, map view, i18n (UI copy stays in the current language), server-rendered annotated JPEGs.
