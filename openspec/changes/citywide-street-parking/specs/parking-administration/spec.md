# Spec Delta

## Purpose

Lets the operator configure which curbs FreePark analyses — camera viewpoints, parking zones and their streets — and keep up with cameras that show new viewpoints, through a single token-protected admin area.

## ADDED Requirements

### Requirement: Admin access requires the configured token
Every admin endpoint SHALL require a bearer token equal to the configured admin token. When no admin token is configured, admin endpoints SHALL be unavailable. The token SHALL NOT be logged or returned.

#### Scenario: Missing or wrong token
- **WHEN** a request to an admin endpoint has no token or a wrong token
- **THEN** the system responds with `401` and performs no change

#### Scenario: Admin disabled
- **WHEN** the deployment has no admin token configured
- **THEN** every admin endpoint responds with `404`

#### Scenario: Repeated wrong tokens
- **WHEN** one client sends more wrong tokens than the configured limit within the limit window
- **THEN** further admin requests from that client receive `429` until the window ends

### Requirement: Camera overview
The admin area SHALL list every monitored camera with its name, online state, newest image time, current analysis status, number of viewpoints, number of zones and number of pending candidates.

#### Scenario: Camera with pending candidates
- **WHEN** camera 34 has two unknown-viewpoint candidates
- **THEN** the overview shows camera 34 with 2 pending candidates

### Requirement: Manage viewpoints
An administrator SHALL be able to create a viewpoint from a stored image of a camera, rename it, replace its reference image, and delete it together with its zones and learned images. Replacing the reference SHALL realign existing zones when the old and new images match.

#### Scenario: Create a viewpoint from the newest image
- **WHEN** an administrator creates viewpoint "Avenue" from camera 47's newest image
- **THEN** later images matching it are recognised as "Avenue"

#### Scenario: Replace reference after the camera was re-aimed
- **WHEN** an administrator replaces the reference of "Avenue" with an image that matches the old reference
- **THEN** the zones of "Avenue" are moved to the new alignment

### Requirement: Manage zones and their street
An administrator SHALL be able to create, edit and delete zones on a viewpoint, each with a name, a curb line of 2 to 64 normalised points, a tolerance band, an optional minimum gap and a required street name of at most 80 characters. Invalid zones SHALL be rejected.

#### Scenario: Create a zone on a street
- **WHEN** an administrator draws a curb line on "Avenue" and assigns it to street "Gran Vía"
- **THEN** the zone is stored and "Gran Vía" appears in the public street list

#### Scenario: Zone without street
- **WHEN** an administrator submits a zone without a street name
- **THEN** the system responds with a validation error and stores nothing

#### Scenario: Street suggestions
- **WHEN** an administrator starts typing a street name
- **THEN** existing street names are offered for reuse

### Requirement: Configuration changes apply without restart
Changes to viewpoints and zones SHALL be used by the analysis of the next images without restarting any process.

#### Scenario: New zone becomes active
- **WHEN** an administrator saves a zone on a viewpoint
- **THEN** the next matching image of that viewpoint is analysed with the new zone

### Requirement: Review unknown-viewpoint candidates
An administrator SHALL be able to list candidates per camera with their newest image and sighting count, promote a candidate to a new viewpoint, or mark it as ignored. Images matching an ignored viewpoint SHALL NOT create candidates or results.

#### Scenario: Promote a candidate
- **WHEN** an administrator promotes a candidate of camera 47 with the name "Crossing"
- **THEN** viewpoint "Crossing" is created with the candidate image as reference and the candidate is removed

#### Scenario: Ignore a viewpoint that shows only the road
- **WHEN** an administrator marks a candidate as ignored
- **THEN** later images of that viewpoint are recognised as ignored, create no candidates and request no detection

### Requirement: Import and export configuration
An administrator SHALL be able to export the full configuration, including reference and learned images, as one JSON file, and to import a file exported either by this system or by the previous browser-based version. Imported zones without a street SHALL be assigned to a street named after the zone.

#### Scenario: Import from the previous version
- **WHEN** an administrator imports a snapshot exported from the browser-based version with zone "Avenue left"
- **THEN** its viewpoints and zones are stored on the server and zone "Avenue left" belongs to street "Avenue left"

#### Scenario: Invalid import
- **WHEN** an administrator imports a file with orphan zones, duplicate identifiers or non-Vigo camera IDs
- **THEN** the import is rejected and the existing configuration is unchanged

### Requirement: Detection usage is visible
The admin area SHALL show detections used in the last hour and last 24 hours, the hourly budget, and per-camera detection counts.

#### Scenario: Budget nearly used
- **WHEN** detections in the last hour reach the hourly budget
- **THEN** the admin area shows the budget as exhausted
