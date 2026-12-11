# Spec Delta

## Purpose

Lets a driver follow the streets they care about and be told, while the app is open, as soon as one of them gains free parking, without creating an account.

## ADDED Requirements

### Requirement: Follow streets in this browser
A visitor SHALL be able to follow and unfollow any street from the home and from the street page. Followed streets SHALL be stored only in the visitor's browser and SHALL survive reloads.

#### Scenario: Follow from the home
- **WHEN** a visitor follows "Gran Vía" and reloads the page
- **THEN** "Gran Vía" is still shown as followed

#### Scenario: Followed street removed
- **WHEN** a followed street no longer exists in the street list
- **THEN** it is silently removed from the followed set

### Requirement: Notify when a followed street gains space
The app SHALL notify the visitor when a followed street changes from a status other than `free` to `free`. The notification SHALL name the street and the free-space count and open the street page when selected.

#### Scenario: Followed street becomes free
- **WHEN** followed street "Urzaiz" goes from `full` to `free` with 1 space
- **THEN** the visitor is notified "Urzaiz: 1 free space"

#### Scenario: Count grows on an already free street
- **WHEN** followed street "Gran Vía" goes from 1 to 2 free spaces
- **THEN** no new notification is shown

#### Scenario: Snapshot after reconnecting
- **WHEN** the app reconnects and the snapshot shows a followed street as `free` that was `full` before the disconnection
- **THEN** the visitor is notified once for that street

### Requirement: Notifications use the available channels
The app SHALL always show an in-app notification and SHALL also show a browser notification when the visitor has granted permission. When permission is denied, the app SHALL explain that only in-app notifications are available.

#### Scenario: Permission granted and tab in background
- **WHEN** a followed street becomes free while the app tab is hidden and permission is granted
- **THEN** a browser notification is shown

#### Scenario: Permission denied
- **WHEN** the visitor denies notification permission
- **THEN** following still works with in-app notifications and the app says so

### Requirement: Notifications are rate limited per street
The app SHALL NOT notify again for the same street within the configured cooldown after a notification for it.

#### Scenario: Street flickers between full and free
- **WHEN** "Urzaiz" becomes free, full and free again within the cooldown
- **THEN** only the first change produces a notification

### Requirement: Optional sound
The visitor SHALL be able to enable a short sound for notifications; it SHALL be off by default and the choice SHALL be remembered.

#### Scenario: Sound enabled
- **WHEN** sound is enabled and a followed street becomes free
- **THEN** a short chime plays with the notification

### Requirement: Alerts work only while the app is open
The app SHALL tell visitors that alerts are delivered only while the app is open in a browser tab.

#### Scenario: Following the first street
- **WHEN** a visitor follows their first street
- **THEN** the app explains that alerts require keeping the app open
