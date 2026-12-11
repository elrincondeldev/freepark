# Spec Delta

## Purpose

Gives drivers a glanceable public web view of which Vigo streets have free parking right now, and lets them verify a free space on the analysed camera image in one tap.

## ADDED Requirements

### Requirement: Streets are visible without setup
Opening the app SHALL show the street list immediately, without asking the visitor for an API key, cameras, zones or any other configuration.

#### Scenario: First visit
- **WHEN** a new visitor opens the app
- **THEN** the street list loads without any setup step

#### Scenario: Landing call to action
- **WHEN** a visitor follows the main call to action on the landing page
- **THEN** they arrive at the street list

### Requirement: Streets with free space come first
The home SHALL list streets with status `free` first, ordered by free-space count, followed by the remaining streets in a visually de-emphasised group. When the visitor grants location, the visitor SHALL be able to order free streets by distance instead.

#### Scenario: Mixed street statuses
- **WHEN** "Gran Vía" has 2 free spaces, "Urzaiz" has 1 and "Colón" is `full`
- **THEN** the home shows "Gran Vía", then "Urzaiz", then "Colón" in the de-emphasised group

#### Scenario: Order by distance
- **WHEN** the visitor grants location and chooses distance ordering
- **THEN** streets with free space are ordered by distance from the visitor

### Requirement: Every figure shows its age
Each street on the home and each image on the street page SHALL show how long ago its newest result was captured, and stale data SHALL be clearly marked as possibly outdated.

#### Scenario: Stale street
- **WHEN** a street has status `stale` with a result from 6 minutes ago
- **THEN** the home shows it as outdated with "6 min ago" and without a free-space count

### Requirement: Home updates live
The home and street page SHALL apply live street updates without reloading, animate count changes, show when the live connection is lost, and resynchronise after reconnecting.

#### Scenario: Street gains a space while open
- **WHEN** a `street` update raises "Urzaiz" from 0 to 1 free space
- **THEN** "Urzaiz" moves into the free group with an animated count

#### Scenario: Connection lost
- **WHEN** the live connection drops
- **THEN** the app shows a reconnecting indicator and, after reconnecting, shows the current snapshot

### Requirement: Street page shows the analysed image
Selecting a street SHALL open a street page with a shareable address that shows, per camera viewpoint, the analysed image with free stretches highlighted in green, occupied stretches in red, the space count and the capture time.

#### Scenario: Open a free street
- **WHEN** the visitor taps "Gran Vía" on the home
- **THEN** the street page shows camera 47's analysed image with the free stretch in green

#### Scenario: Shared link
- **WHEN** a visitor opens a copied street page address directly
- **THEN** the same street page is shown

#### Scenario: Street no longer exists
- **WHEN** a visitor opens the address of a street that no longer exists
- **THEN** the app shows a not-found message with a link back to the home

### Requirement: Degraded service is explained
The app SHALL show an empty state when no streets are configured and a notice when the API is unreachable or reports the worker as down, while still showing the last data it has.

#### Scenario: No streets configured
- **WHEN** the street list is empty
- **THEN** the home explains that no streets are being analysed yet

#### Scenario: Worker down
- **WHEN** health reports the worker as down
- **THEN** the home shows a notice that data may be outdated

### Requirement: Usable on phones
The home and street page SHALL be fully usable on a 360 px wide screen with touch, without horizontal scrolling, and the admin area SHALL NOT be linked from public pages.

#### Scenario: Phone in the car
- **WHEN** the app is opened on a 360 px wide phone
- **THEN** street names, counts and ages are readable and each street is a single tap target
