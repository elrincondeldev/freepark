import type { Point } from '@/shared/lib'

export type StreetStatus = 'free' | 'full' | 'stale' | 'no_data'

export interface StreetSummary {
  id: string
  name: string
  lat: number | null
  lon: number | null
  freeSpaces: number
  status: StreetStatus
  updatedAt: string | null
  cameras: number
}

/** One analysed curb: free stretches and stretches taken by parked cars (0..1 coordinates). */
export interface StreetZone {
  zoneId: number
  name: string
  spaces: number
  available: { polygon: Point[]; spaces: number }[]
  occupied: { polygon: Point[] }[]
}

/** One analysed camera viewpoint that covers part of a street. */
export interface StreetEntry {
  cameraId: string
  cameraName: string
  viewId: number
  viewName: string
  frameId: string
  frameUrl: string
  capturedAt: string
  freshness: 'fresh' | 'stale'
  freeSpaces: number
  zones: StreetZone[]
}

export interface Health {
  status: 'ok'
  worker: { up: boolean; lastHeartbeat: string | null }
  cameras: { monitored: number; offline: number }
  detection: { enabled: boolean; usedLastHour: number; budgetPerHour: number }
}

export interface StreetsSnapshot {
  streets: StreetSummary[]
  generatedAt: string
}

export interface StreetDetail {
  street: StreetSummary
  entries: StreetEntry[]
}

/** Server → client messages on /ws. */
export type StreetMessage =
  | { type: 'streets'; streets: StreetSummary[]; health?: Health; generatedAt: string }
  | { type: 'street'; street: StreetSummary }
  | { type: 'health'; health: Health }
  | { type: 'pong' }
