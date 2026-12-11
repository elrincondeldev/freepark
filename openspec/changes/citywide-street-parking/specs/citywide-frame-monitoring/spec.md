# Spec Delta

## Purpose

Keeps every official Vigo traffic camera under continuous server-side observation, independent of any visitor, so that new images are captured and handed to analysis while respecting the camera publisher and the operator's detection budget.

## ADDED Requirements

### Requirement: Monitoring runs independently of visitors
The system SHALL monitor cameras from a background worker that starts with the deployment and keeps running whether or not any browser is connected. Visitors SHALL NOT be able to start, stop or select monitored cameras.

#### Scenario: No visitors connected
- **WHEN** the worker is running and no browser is connected to the API
- **THEN** cameras continue to be polled and new images continue to be analysed

#### Scenario: Legacy subscription message
- **WHEN** a WebSocket client sends a `subscribe` message containing camera IDs or a Replicate key
- **THEN** the system does not start monitoring any camera because of it and does not store the key

### Requirement: Every catalogue camera is monitored
The worker SHALL monitor every camera in the official Vigo catalogue and SHALL refresh its camera set when the catalogue cache is refreshed, adding new cameras and stopping removed ones.

#### Scenario: Catalogue gains a camera
- **WHEN** a catalogue refresh returns a camera ID that was not monitored
- **THEN** the worker starts monitoring that camera without a restart

#### Scenario: Catalogue unavailable at start-up
- **WHEN** the official catalogue cannot be retrieved when the worker starts
- **THEN** the worker monitors every camera that has at least one stored viewpoint and retries the catalogue later

### Requirement: Poll frequency depends on configuration
Cameras with at least one viewpoint that has zones SHALL be polled at the configured active interval; other cameras SHALL be polled at the configured, longer idle interval so administrators still see recent images and unknown-viewpoint candidates.

#### Scenario: Configured camera
- **WHEN** a camera has a viewpoint with at least one zone
- **THEN** the worker polls it at the active interval

#### Scenario: Camera gains its first zone
- **WHEN** an administrator creates the first zone on any viewpoint of an idle camera
- **THEN** the worker switches that camera to the active interval within one idle interval

### Requirement: Polling is polite to the publisher
The worker SHALL use conditional requests, SHALL cap the total request rate to the camera publisher at the configured requests per second across all cameras, and SHALL back off exponentially per camera on failures up to the configured maximum.

#### Scenario: Unchanged image
- **WHEN** the publisher answers a poll with `304 Not Modified` or an image whose hash equals the previous one
- **THEN** no frame is stored and no analysis is scheduled

#### Scenario: Many cameras due at once
- **WHEN** more cameras are due for polling than the request-rate cap allows
- **THEN** the worker delays the excess polls instead of exceeding the cap

#### Scenario: Camera keeps failing
- **WHEN** a camera fails the configured number of consecutive polls
- **THEN** the camera is reported offline and its existing results age normally until it recovers

### Requirement: Latest image wins per camera
The worker SHALL analyse at most one image per camera at a time; when newer images arrive during an analysis, only the newest SHALL be analysed next.

#### Scenario: Two images arrive during an analysis
- **WHEN** images B and C arrive for a camera while image A is being analysed
- **THEN** C is analysed after A and B is never analysed

### Requirement: Detection is bounded by an hourly budget
The worker SHALL NOT request more vehicle detections than the configured maximum per rolling hour. Images that would exceed the budget SHALL be skipped without detection and the affected results SHALL age normally.

#### Scenario: Budget exhausted
- **WHEN** the number of detections in the last hour has reached the configured maximum
- **THEN** further images are not sent for detection until the rolling window allows it, and no error is shown to visitors

#### Scenario: Detection credentials missing
- **WHEN** no server detection key is configured and the fake detector is not selected
- **THEN** the worker keeps polling and recognising viewpoints but publishes no zone results, and health reports detection as disabled

### Requirement: Frames needed for display are retained
The system SHALL keep a bounded number of recent frames per camera and SHALL NOT delete a frame that is referenced by a currently published zone result or a pending candidate.

#### Scenario: Pruning a published frame
- **WHEN** retention pruning runs and the oldest frame of a camera is referenced by a published result
- **THEN** that frame is kept and a newer unreferenced frame is pruned instead, if any

### Requirement: Worker health is observable
The system SHALL expose through `GET /api/health` whether the worker is alive (heartbeat within a configured age), the number of monitored and offline cameras, whether detection is enabled and the detections used in the last hour.

#### Scenario: Worker stopped
- **WHEN** the worker has not written a heartbeat for longer than the configured age
- **THEN** `GET /api/health` reports the worker as down while the API keeps serving existing results
