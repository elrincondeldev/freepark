# Spec Delta

## Purpose

Provides a single, trustworthy directory of official Vigo traffic cameras and ensures that every monitored image originates from that city's public camera service.

## ADDED Requirements

### Requirement: Vigo is the only camera directory
The system SHALL expose Vigo as its only browsable camera directory and SHALL NOT list directories for other cities, provinces or road networks.

#### Scenario: Listing available directories
- **WHEN** a client requests `GET /api/catalog/cities`
- **THEN** the response contains exactly one directory whose `id` is `vigo`, name is `Vigo` and scope is `city`

#### Scenario: Requesting an unsupported directory
- **WHEN** a client requests cameras for any catalogue city other than `vigo`
- **THEN** the system responds with `404` and does not retrieve an external camera listing

### Requirement: Vigo catalogue entries use official sources
The Vigo directory SHALL return camera entries with canonical IDs, display names, coordinates and preview URLs derived exclusively from the official Vigo listing and camera URL template.

#### Scenario: Loading the Vigo directory
- **WHEN** a client requests `GET /api/catalog/cities/vigo/cameras`
- **THEN** every returned entry has a canonical numeric ID and a `previewUrl` on `camaras.vigo.org`
- **AND** every entry's `input` is its canonical numeric ID

#### Scenario: Vigo listing is unavailable
- **WHEN** the official Vigo listing cannot be retrieved or parsed
- **THEN** the system responds with `502` and does not substitute cameras from another provider

### Requirement: Camera identifiers are canonical Vigo identifiers
The system SHALL accept one-to-three-digit numeric camera identifiers, normalize them with leading zeroes to at least two digits, and reject custom or nonnumeric identifiers.

#### Scenario: Normalizing a numeric identifier
- **WHEN** a client probes camera `4`
- **THEN** the system uses camera ID `04` and requests the corresponding official Vigo image

#### Scenario: Rejecting a legacy custom identifier
- **WHEN** a client supplies an identifier beginning with `c_` or any nonnumeric camera identifier
- **THEN** the system rejects it without fetching a camera image

### Requirement: Manual camera input is restricted to Vigo
Manual camera input SHALL accept only a numeric Vigo ID or an official unauthenticated HTTP(S) URL whose host is `camaras.vigo.org` and whose query identifies a numeric camera.

#### Scenario: Adding from an official Vigo URL
- **WHEN** a client submits a valid `camaras.vigo.org` camera URL containing `id=47`
- **THEN** the system resolves it to camera `47` and probes that official source

#### Scenario: Adding an external camera URL
- **WHEN** a client submits a public JPEG URL on any other host
- **THEN** the system responds with `400` and does not fetch that URL

#### Scenario: Adding a URL without a camera ID
- **WHEN** a client submits a `camaras.vigo.org` URL without a numeric `id` query value
- **THEN** the system responds with `400`

### Requirement: Custom source registration is unavailable
The system SHALL NOT provide an API for registering arbitrary per-browser camera source URLs.

#### Scenario: Calling the removed registration endpoint
- **WHEN** a client sends `POST /api/cameras/sources`
- **THEN** the system responds with `404` and does not register or fetch any supplied URL

### Requirement: Only Vigo cameras enter live monitoring
Every polling, probing, reanalysis, frame-serving and subscription path SHALL validate the canonical Vigo camera ID before accessing stored data or the upstream provider.

#### Scenario: Subscribing to a mixed camera list
- **WHEN** a WebSocket client subscribes to `["04", "madrid-12", "c_0123456789abcdef01234567"]`
- **THEN** only `04` is accepted for monitoring and no external source is contacted

#### Scenario: Requesting a frame with an invalid ID
- **WHEN** a client requests a frame using a non-Vigo camera identifier
- **THEN** the system rejects the request and does not read or return a frame for that identifier

### Requirement: Stored browser selections exclude unsupported cameras
The web application SHALL discard persisted custom and non-Vigo camera selections before subscribing or restoring browser state, while retaining valid Vigo selections.

#### Scenario: Restoring a legacy mixed watchlist
- **WHEN** browser storage contains Vigo, other-city and custom camera entries
- **THEN** the application retains only valid Vigo entries and subscribes only to those cameras
