<p align="center"><img src="apps/web/public/logo.svg" width="88" height="88" alt="FreePark logo" /></p>
<h1 align="center">FreePark</h1>
<p align="center"><strong>Find a free spot in Vigo before you get there.</strong></p>

FreePark watches the City of Vigo's public traffic cameras around the clock, detects parked
vehicles with [Replicate](https://replicate.com) and shows, at a glance, **which streets have
a free spot right now**. Tap a street to see the analysed camera image with the free stretch
in **green** and parked cars in **red**. No sign-up, no keys: just open the app.

- **Streets at a glance.** The home lists streets with free spaces first, each with how many
  spaces and how old the image is. Results older than a few minutes are marked stale and stop
  counting, so a camera that turned away never shows an old "free".
- **Cameras that turn.** Vigo's cameras rotate between presets. Each viewpoint is saved once
  by an administrator; ORB/RANSAC matching recognises it again and applies its zones. Images
  of unknown viewpoints are queued for review and never cost an AI call.
- **Street alerts.** Follow a street and get an in-app (and, if allowed, browser) alert when
  it goes from full to free.
- **One server, one key.** A background worker analyses configured viewpoints with the
  server's Replicate token under an hourly budget; visitors only read the results.

```
apps/web   React + TypeScript + Tailwind + Framer Motion + Zustand (Vite)
apps/api   Node.js 22 + TypeScript + Fastify + OpenCV.js workers + Sharp + Replicate
```

## Getting started

### Docker

```bash
cp .env.example .env          # optional; set DETECTOR=fake for local UI work
docker compose up --build
```

Open <http://localhost:8080/app> for the street list and <http://localhost:8080/admin> for the
admin area (set `ADMIN_TOKEN` in `.env`, at least 32 characters, e.g. `openssl rand -hex 32`).
Compose starts three containers: `web` (nginx, serves the app and proxies `/api` and `/ws`),
`api` (public API) and `worker` (camera polling and analysis). `api` and `worker` share the
`freepark_data` volume (SQLite database and images). Health: `GET /api/health`.

### Local development

Requirements: **Node.js 22+ and npm**. Python, `uv` and a system OpenCV installation are not
needed.

```bash
npm ci
npm run dev:api     # Fastify on :4000; reads .env in the current directory
npm run dev:worker  # camera polling and analysis; same .env
npm run dev         # Vite on :5173; proxies /api and /ws to :4000
```

Run each command in its own terminal from the repository root. The web app opens on
<http://localhost:5173>. Without `REPLICATE_API_TOKEN` the worker still polls cameras and
recognises viewpoints, but reports analysis as disabled. `DETECTOR=fake` provides
deterministic detections without external AI calls.

```bash
npm run typecheck  # TypeScript in both workspaces
npm test           # Vitest: API unit/integration/WebSocket + web tests
npm run lint       # ESLint for both workspaces and Prettier for web
npm run build      # compiled Fastify API and Vite production bundle
```

## Setting up streets (admin)

1. Open `/admin` and enter the `ADMIN_TOKEN`. The overview lists every Vigo camera with its
   status, newest image, viewpoints, zones and unknown-viewpoint candidates.
2. On a camera, save the current image as a viewpoint, or **promote** a candidate the worker
   collected. Viewpoints without curb parking can be **ignored**: they are recognised and
   never analysed.
3. Draw curb zones on the viewpoint and give each one a **street** (suggestions help reuse
   the same name). A street can combine zones from several cameras.
4. **Export** the configuration for backups; **Import** also accepts files exported by the
   previous browser-based version (each zone then joins a street named after the zone).
5. **Usage** shows detections in the last hour and day against `MAX_PREDICTIONS_PER_HOUR`.

**Migration from the browser-based version:** export your data from the old app before
upgrading, then import it in `/admin` and assign streets. The new web app clears the old
browser data (cameras, zones, the stored Replicate key) on first load.

## The Replicate key and budget

The server's `REPLICATE_API_TOKEN` (create one at
<https://replicate.com/account/api-tokens>) pays for every detection. Only images of
configured viewpoints are analysed, each new image at most once, and never more than
`MAX_PREDICTIONS_PER_HOUR` per rolling hour. The token lives only in the server `.env`; it is
never logged, stored or sent to browsers. Low-credit Replicate accounts are rate limited.

## Hosting

See **[DEPLOY.md](DEPLOY.md)** for the Docker/Caddy HTTPS setup. Keep only the proxy public
and serve the admin area over HTTPS only. The host must be in Spain: Vigo's camera server
refuses foreign networks. Run one worker; back up the `freepark_data` volume.

The official catalogue comes from
[Concello de Vigo open data](https://datos.vigo.org/data/trafico/camaras-trafico.json) and is
cached for six hours. Camera images belong to their publisher; check its terms before
running a public instance.

## API

See **[apps/api/README.md](apps/api/README.md)** for configuration and REST/WebSocket
contracts. Tests never require live Vigo or Replicate access.

## License

[MIT](LICENSE) © 2026 Jose Ramon Montes Hermida. The license covers this code, not camera
images or Replicate models.
