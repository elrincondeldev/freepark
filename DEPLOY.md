# Deploying FreePark

FreePark runs on one Docker host. Caddy terminates HTTPS and forwards everything to nginx,
which serves the React app and proxies `/api` and `/ws` to the Node.js/Fastify API. A
separate `worker` container polls Vigo's cameras and runs the analysis. Only Caddy is
publicly reachable in production.

```
browser ──https──▶ caddy :443 ──▶ web (nginx) ──/api, /ws──▶ api (Fastify, Node 22)
                                                               │  SQLite + images
                                                    freepark_data volume (/data)
                                                               │
                         camaras.vigo.org ◀── worker ──▶ Replicate (server token, hourly budget)
```

`api` and `worker` share the `freepark_data` volume: the SQLite database (viewpoints, zones,
streets, results) and the reference images. **Back it up** (see *Day to day*). Run exactly one
worker.

> **The server must stay in Spain.** Vigo's camera server (and other Spanish city cameras)
> refuse foreign IP addresses. Check that the host can download an official Vigo image before
> deploying.

## 1. Prepare a server and DNS

Use Ubuntu 24.04 with at least 2 GB RAM and 1–2 vCPUs. Open TCP ports 22, 80 and 443 (plus
UDP 443 for HTTP/3), and point your domain's A record at the server. Optionally configure an
AAAA record for its IPv6 address.

After logging in, verify Vigo access:

```bash
curl -s -o /dev/null -m 15 -w "vigo: %{http_code} %{size_download} bytes\n" \
  "https://camaras.vigo.org/webcam/cam.php?id=09"
```

A successful check returns `200` and thousands of bytes. If it returns `000 0 bytes`, choose
another network/provider.

Install Docker:

```bash
apt update && apt upgrade -y && curl -fsSL https://get.docker.com | sh
```

## 2. Configure and start

```bash
git clone https://github.com/elrincondeldev/freepark.git /opt/freepark
cd /opt/freepark
cat > .env <<EOF
COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml
DOMAIN=getfreepark.com
ADMIN_TOKEN=$(openssl rand -hex 32)
REPLICATE_API_TOKEN=r8_your_token_here
MAX_PREDICTIONS_PER_HOUR=300
EOF
chmod 600 .env
docker compose up -d --build
```

Replace `getfreepark.com` with your domain and put your Replicate token in
`REPLICATE_API_TOKEN`. Keep `.env` private: `ADMIN_TOKEN` opens `/admin`, and the Replicate
token pays for every detection (`MAX_PREDICTIONS_PER_HOUR` caps the spend). Read the admin
token with `grep ADMIN_TOKEN .env` when you need it. Other settings from `.env.example` can be
added too. The API Dockerfile performs the npm build and runs as an unprivileged Node user.

Watch certificate issuance:

```bash
docker compose logs -f caddy
```

Then verify:

```bash
curl -fsS https://getfreepark.com/api/health
# {"status":"ok","worker":{"up":true,...},"cameras":{"monitored":61,...},"detection":{"enabled":true,...}}
```

`worker.up` must be `true` and `detection.enabled` must be `true` once the Replicate token is
set. Then open `https://getfreepark.com/admin`, sign in with the admin token and set up
viewpoints and street zones (see the README). The public list is at
`https://getfreepark.com/app`. Docker healthchecks: `api` checks `/api/health`, `worker`
checks that its heartbeat is recent.

## Migrating from the browser-based version

1. **Before upgrading**, open the old app in the browser that holds your zones and use
   **Data → Export**. Keep that file: the new app clears old browser data on first load.
2. Add `ADMIN_TOKEN` and `REPLICATE_API_TOKEN` to `.env` and deploy as above (`api`, `worker`,
   `web` and the `freepark_data` volume).
3. Open `/admin` → **Import** and choose the exported file. Each zone joins a street named
   after the zone; rename streets per zone in the camera pages.
4. Check `/api/health` (worker up, detection enabled) and that `/app` lists the streets.
5. Rollback: check out the previous release and `docker compose up -d --build`. The old version
   ignores the volume; its users start empty, so keep the export from step 1.

## 3. Update

```bash
cd /opt/freepark
git pull
docker compose up -d --build
docker image prune -f
```

Viewpoints, zones, streets and results live in the `freepark_data` volume and survive updates;
database migrations run automatically when the containers start.

## Day to day

| Task | Command in `/opt/freepark` |
|---|---|
| Status and health | `docker compose ps` |
| API logs | `docker compose logs -f api` |
| Worker logs | `docker compose logs -f worker` |
| Detection usage | `/admin` → Usage, or `detection.usedLastHour` in `/api/health` |
| Back up data | `docker compose exec api node -e "require('better-sqlite3')('/data/freepark.db').backup('/data/backup.db')"`, then `docker compose cp api:/data ./freepark-backup` |
| Web/proxy logs | `docker compose logs -f web caddy` |
| Restart | `docker compose restart` |
| Stop | `docker compose down` |
| Local smoke with fake AI | `DETECTOR=fake ADMIN_TOKEN=$(openssl rand -hex 32) docker compose up --build` |

Production logging is capped by `docker-compose.prod.yml`. For uptime alerts, monitor
`https://YOUR_DOMAIN/api/health`.

## Troubleshooting

- **Certificate warnings:** confirm DNS and inbound ports 80/443. Caddy retries automatically.
- **502 after an update:** wait for the API healthcheck, then inspect `docker compose logs api`.
- **Camera directory unavailable:** inspect API logs and check `datos.vigo.org`; stale cached
  entries are used when a refresh fails.
- **Cameras offline / probe fails:** run the Vigo `curl` check on the host. A non-Spanish IP
  is refused by Vigo.
- **Worker down in `/api/health`:** `docker compose logs worker`; the heartbeat is written
  every 5 s and counts as down after `WORKER_HEARTBEAT_MAX_AGE_SECONDS`.
- **Analysis disabled:** set `REPLICATE_API_TOKEN` in `.env` and run `docker compose up -d`.
  To test the full UI without one, use `DETECTOR=fake`.
- **Streets stay stale:** the cameras may be showing unknown viewpoints. Review candidates in
  `/admin` and promote or ignore them; check `/admin` → Usage for an exhausted budget.
- **`/admin` says the admin area is turned off:** `ADMIN_TOKEN` is unset in `.env`.
- **WebSocket disconnects:** keep nginx's `/ws` upgrade configuration.
