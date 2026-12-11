import { isFree, sortStreets, type StreetSummary } from '@/entities/street'
import { distanceKm, type Coords } from '@/shared/lib'

export interface StreetGroups {
  free: StreetSummary[]
  others: StreetSummary[]
}

/** Free streets first (by count, or by distance when a position is given), then the rest. */
export function groupStreets(streets: StreetSummary[], near: Coords | null): StreetGroups {
  const sorted = sortStreets(streets)
  const free = sorted.filter(isFree)
  const others = sorted.filter((s) => !isFree(s))
  if (near) {
    const dist = (s: StreetSummary) =>
      s.lat === null || s.lon === null ? Infinity : distanceKm(near, { lat: s.lat, lon: s.lon })
    free.sort((a, b) => dist(a) - dist(b))
  }
  return { free, others }
}
