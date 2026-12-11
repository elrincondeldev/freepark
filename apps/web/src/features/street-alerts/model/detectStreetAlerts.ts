import { isFree, type StreetStatus, type StreetSummary } from '@/entities/street'

/** No second alert for the same street within this window. */
export const STREET_ALERT_COOLDOWN_MS = 5 * 60_000

export interface StreetMemory {
  /** last known status; free means "has space" */
  free: boolean
  status: StreetStatus
  lastAlertAt: number | null
}

export interface StreetAlert {
  streetId: string
  name: string
  freeSpaces: number
}

/**
 * Compares followed streets against what was seen before and returns the ones that just
 * gained space (non-free → free). The first sighting of a street never alerts. Memory
 * survives reconnect snapshots, so a street that was full before a disconnection and is
 * free in the next snapshot alerts once.
 */
export function detectStreetAlerts(
  memory: Map<string, StreetMemory>,
  streets: Record<string, StreetSummary>,
  followed: readonly string[],
  now: number,
): StreetAlert[] {
  const alerts: StreetAlert[] = []
  for (const id of followed) {
    const street = streets[id]
    if (!street) continue
    const free = isFree(street)
    const before = memory.get(id)
    const next: StreetMemory = {
      free,
      status: street.status,
      lastAlertAt: before?.lastAlertAt ?? null,
    }
    if (before && !before.free && free) {
      const cooling =
        before.lastAlertAt !== null && now - before.lastAlertAt < STREET_ALERT_COOLDOWN_MS
      if (!cooling) {
        next.lastAlertAt = now
        alerts.push({ streetId: id, name: street.name, freeSpaces: street.freeSpaces })
      }
    }
    memory.set(id, next)
  }
  for (const id of memory.keys()) if (!followed.includes(id)) memory.delete(id)
  return alerts
}

export const describeStreetAlert = (a: StreetAlert) =>
  `${a.name}: ${a.freeSpaces} free space${a.freeSpaces === 1 ? '' : 's'}`
