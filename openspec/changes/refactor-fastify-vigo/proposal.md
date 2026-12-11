# Proposal

## Why

The product is specifically useful for finding street parking in Vigo, but the backend currently carries a Python/FastAPI and native OpenCV toolchain plus catalogues and custom-source support for unrelated locations. Consolidating the service on Node.js with Fastify and restricting ingestion to Vigo will simplify development and deployment while making the product's geographic scope explicit and enforceable.

## What Changes

- Replace the Python/FastAPI API with a TypeScript Node.js service built on Fastify, including REST routes, WebSocket updates, configuration, validation, error handling and graceful shutdown.
- Port frame polling and storage, per-browser sessions, Replicate detection, camera-view recognition, image-quality checks and parking occupancy calculations to Node.js; preserve their existing public contracts and behaviour unless listed as breaking below.
- **BREAKING**: Limit the camera catalogue to Vigo and remove the Madrid, Málaga and DGT loaders. The existing catalogue endpoints remain available, with `vigo` as the only valid city.
- **BREAKING**: Accept only numeric Vigo camera IDs and official `camaras.vigo.org` camera URLs. Remove custom public-JPEG sources and `POST /api/cameras/sources`; reject other cities, hosts and custom camera IDs.
- Simplify the camera finder and its copy for Vigo, and prevent previously saved non-Vigo/custom browser cameras from being subscribed to or restored into the API.
- Replace Python tooling and Docker assets with Node.js equivalents, update workspace scripts, environment examples, Compose and documentation, and port the automated test suite.

## Capabilities

### New Capabilities

- `vigo-camera-catalog`: Exclusive discovery, validation and ingestion of official Vigo traffic cameras, including rejection of unsupported locations and custom sources.

### Modified Capabilities

_None — the repository has no archived main specs. Other behaviour is preserved as part of the implementation migration._

## Impact

- **API**: all of `apps/api/` changes from Python to TypeScript; runtime, validation, image-processing and test dependencies change. Public REST and WebSocket contracts otherwise remain compatible.
- **Frontend**: camera catalogue/loading, manual-add flow, search copy, stored-camera filtering and related tests under `apps/web/src/`.
- **Tooling/deployment**: root npm workspaces and scripts, `apps/api/Dockerfile`, Compose files, `.env.example`, `.dockerignore`, `README.md`, `DEPLOY.md` and API documentation.
- **Dependencies**: Fastify and Node.js replace FastAPI/Uvicorn; Node-compatible JPEG/image-analysis libraries replace OpenCV/NumPy; Replicate remains the external detector and `camaras.vigo.org` remains the sole frame provider.
- **Out of scope**: changing detection models or parking algorithms for accuracy reasons, adding persistence/accounts, supporting another city through configuration, or retaining a Python sidecar.
