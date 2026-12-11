# Spec Delta

## Purpose

Turns each new camera image into trustworthy per-zone free-space results only when the camera's current viewpoint is known, so that cameras rotating between viewpoints at random never produce results for the wrong curb.

## ADDED Requirements

### Requirement: Poor images are not analysed
The system SHALL reject an image as low quality when it is too blurred or too dark according to the configured thresholds. A rejected image SHALL NOT be sent for detection and SHALL NOT change any published result.

#### Scenario: Image taken while the camera is moving
- **WHEN** a new image is too blurred to pass the quality check
- **THEN** no detection is requested and every zone keeps its previous result and age

#### Scenario: Night image
- **WHEN** a new image is darker than the configured threshold
- **THEN** it is rejected as low quality and the camera's status records the reason

### Requirement: Viewpoint is recognised before detection
The system SHALL compare each accepted image with the stored reference and learned images of every viewpoint of its camera, excluding the timestamp banner, and SHALL accept the best match only when it meets the configured minimum of consistent feature matches.

#### Scenario: Known viewpoint
- **WHEN** an image of camera 47 matches viewpoint "Avenue" above the threshold
- **THEN** the image is analysed against the zones of "Avenue"

#### Scenario: Small camera movement
- **WHEN** the camera has drifted slightly since the reference image was saved
- **THEN** the zones are re-projected onto the image using the recognised alignment before vehicles are assigned to them

### Requirement: Unknown viewpoints produce no results
When no viewpoint matches, the system SHALL NOT request detection, SHALL NOT publish or change any zone result, and SHALL record the camera status as `unknown_view`.

#### Scenario: Camera rotated to an unconfigured viewpoint
- **WHEN** camera 47 publishes an image of a viewpoint that has no stored match
- **THEN** no detection is requested, results for the zones of "Avenue" keep aging from their last update, and the camera status becomes `unknown_view`

### Requirement: Unknown viewpoints are queued as candidates
The system SHALL keep unknown-viewpoint images as candidates for administrators, grouping images that match each other into one candidate, keeping the newest image of each group, and capping the number of candidate groups per camera.

#### Scenario: Same unknown viewpoint seen twice
- **WHEN** two unknown images of camera 47 match each other
- **THEN** a single candidate exists for them, showing the newer image and a sighting count of two

#### Scenario: Candidate cap reached
- **WHEN** a camera already has the maximum number of candidate groups and a new unrelated unknown image arrives
- **THEN** the least recently seen candidate group is replaced

### Requirement: Viewpoints without zones are not analysed
The system SHALL NOT request detection for an image whose recognised viewpoint has no zones.

#### Scenario: Viewpoint saved but zones not drawn yet
- **WHEN** an image matches a viewpoint that has no zones
- **THEN** no detection is requested and the camera status records the recognised viewpoint

### Requirement: Free space is derived from parked vehicles
For a recognised viewpoint with zones, the system SHALL detect vehicles, assign each to at most one zone band, and report as free every stretch of the curb long enough for at least one vehicle with the configured margin, together with the number of spaces it holds.

#### Scenario: Gap between two parked cars
- **WHEN** two cars parked on a zone leave a stretch longer than one learned car length times the margin
- **THEN** that stretch is reported as free with at least one space

#### Scenario: Vehicle outside every band
- **WHEN** a detection lies on the sidewalk outside every zone band
- **THEN** it does not occupy any zone

### Requirement: Free space is confirmed per viewpoint
A stretch SHALL be reported free only after it has been free in the configured number of consecutive analysed images of the same viewpoint; occupation SHALL be reported immediately. Images of other viewpoints in between SHALL NOT reset this count.

#### Scenario: Camera alternates between two viewpoints
- **WHEN** camera 47 shows "Avenue", then "Crossing", then "Avenue" again with the same stretch free both times
- **THEN** that stretch is reported free after the second "Avenue" image

#### Scenario: Viewpoint not seen for a long time
- **WHEN** a viewpoint has not been seen for longer than the configured confirmation age
- **THEN** its confirmation history is discarded and free space must be confirmed again

#### Scenario: Zone edited
- **WHEN** an administrator changes a zone's line or band
- **THEN** that zone's confirmation history and learned spacing restart

### Requirement: Viewpoints learn lighting variations
After a confident match, the system SHALL add the image as an additional learned image of that viewpoint when its brightness differs sufficiently from the existing ones, up to the configured maximum per viewpoint.

#### Scenario: First evening image
- **WHEN** a confidently matched image is much darker than every stored image of its viewpoint and the maximum is not reached
- **THEN** it is stored as a learned image and used for later matching
