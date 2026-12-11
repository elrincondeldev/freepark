# Spec Delta

## Purpose

Exposes free curb space in Vigo grouped by street, with an explicit freshness for every figure, through a public read-only API that any visitor can use without configuration.

## ADDED Requirements

### Requirement: Every zone belongs to one street
Each zone SHALL be assigned to exactly one street with a display name. A street SHALL have a stable identifier derived from its normalised name and SHALL exist while at least one zone is assigned to it.

#### Scenario: Two zones on the same street from different cameras
- **WHEN** zones on cameras 47 and 34 are both assigned to "Gran Vía"
- **THEN** a single street "Gran Vía" groups both zones

#### Scenario: Name differing only in case or accents
- **WHEN** an administrator assigns a zone to "gran via" while "Gran Vía" exists
- **THEN** the zone joins the existing street "Gran Vía"

### Requirement: Zone results have a freshness
Each published zone result SHALL be `fresh` until the configured fresh age has passed since its image was captured, then `stale` until the configured expiry age, and SHALL then be treated as having no data.

#### Scenario: Camera rotated away
- **WHEN** camera 47 has shown only other viewpoints for longer than the fresh age
- **THEN** the results of the zones of "Avenue" are reported as `stale` with their capture time

#### Scenario: Result expired
- **WHEN** a zone's last result is older than the expiry age
- **THEN** that zone contributes no spaces and no status to its street

### Requirement: Street availability counts only fresh results
A street's free-space count SHALL be the sum of spaces of its zones' fresh results. Its status SHALL be `free` when that sum is at least one, `full` when it has fresh results and the sum is zero, `stale` when it has only stale results, and `no_data` otherwise.

#### Scenario: One fresh free zone and one stale free zone
- **WHEN** a street has a fresh zone with 1 space and a stale zone with 2 spaces
- **THEN** the street reports 1 free space with status `free`

#### Scenario: Only stale results
- **WHEN** every zone of a street has a stale result
- **THEN** the street reports status `stale`, 0 free spaces and the time of its newest result

### Requirement: Public street list
`GET /api/streets` SHALL return every street with its identifier, name, approximate coordinates, free-space count, status, newest result time and number of cameras, without authentication.

#### Scenario: Listing streets
- **WHEN** an anonymous client requests `GET /api/streets`
- **THEN** the response lists every street that has at least one zone, including streets with status `no_data`

### Requirement: Public street detail
`GET /api/streets/{id}` SHALL return the street summary and, for each camera viewpoint with a non-expired result, the camera name, viewpoint name, frame URL, capture time, freshness and per-zone free and occupied polygons with space counts. Unknown identifiers SHALL return `404`.

#### Scenario: Street with a fresh result
- **WHEN** a client requests the detail of a street with a fresh result on camera 47
- **THEN** the entry for camera 47 includes a frame URL and free polygons in normalised image coordinates

#### Scenario: Unknown street
- **WHEN** a client requests `GET /api/streets/unknown-street`
- **THEN** the system responds with `404`

### Requirement: Polygons match the image they come from
Every free or occupied polygon returned for a result SHALL refer to the exact frame of that result, never to a newer frame of the same camera that may show another viewpoint.

#### Scenario: Camera rotated after the result
- **WHEN** camera 47's newest image shows another viewpoint than its last "Avenue" result
- **THEN** the street detail for "Avenue" returns the frame URL of the analysed "Avenue" image

### Requirement: Live street updates
The WebSocket endpoint `/ws` SHALL send a complete `streets` snapshot on connection and a `street` message whenever a street's count, status or newest result time changes, including freshness transitions, without requiring any client message.

#### Scenario: Space becomes free
- **WHEN** a zone on "Gran Vía" is confirmed free
- **THEN** connected clients receive a `street` message for "Gran Vía" with the new count within a few seconds

#### Scenario: Result goes stale
- **WHEN** the only fresh result of a street passes the fresh age
- **THEN** connected clients receive a `street` message with status `stale`

### Requirement: Public interface is read-only and session-free
Public endpoints SHALL NOT accept data that changes monitoring, viewpoints, zones or results. Browser session restore and per-browser identifiers SHALL NOT exist.

#### Scenario: Legacy state restore
- **WHEN** a client calls `POST /api/state` or `GET /api/state`
- **THEN** the system responds with `404`

#### Scenario: Unauthenticated zone creation
- **WHEN** an anonymous client attempts to create, edit or delete a viewpoint or zone
- **THEN** the system rejects the request and nothing changes
