import type { Street, View, Zone } from './repository.js'
import type { ZoneResult } from './results.js'

export type Freshness = 'fresh' | 'stale' | 'expired'
export type StreetStatus = 'free' | 'full' | 'stale' | 'no_data'
export interface FreshnessLimits { freshSeconds: number; expireSeconds: number }
export interface CameraInfo { name: string; lat: number; lon: number }
export interface StreetSummary { id: string; name: string; lat: number | null; lon: number | null; freeSpaces: number; status: StreetStatus; updatedAt: string | null; cameras: number }
export interface StreetEntry {
  cameraId: string; cameraName: string; viewId: number; viewName: string; frameId: string; frameUrl: string; capturedAt: string; freshness: Exclude<Freshness, 'expired'>; freeSpaces: number
  zones: { zoneId: number; name: string; spaces: number; available: ZoneResult['available']; occupied: ZoneResult['occupied'] }[]
}
export interface StreetDetail { street: StreetSummary; entries: StreetEntry[] }
export interface StreetData { streets: Street[]; zones: Zone[]; views: View[]; results: ZoneResult[]; cameras: Map<string, CameraInfo> }

export function freshness(capturedAt: string, now: number, limits: FreshnessLimits): Freshness {
  const age = (now - Date.parse(capturedAt)) / 1000
  if (!Number.isFinite(age)) return 'expired'
  return age <= limits.freshSeconds ? 'fresh' : age <= limits.expireSeconds ? 'stale' : 'expired'
}
export const frameUrl = (cameraId: string, frameId: string) => `/api/cameras/${cameraId}/frames/${frameId}.jpg`

/** Groups the inputs by street once; summaries and details are computed from it. */
export class StreetIndex {
  private zonesByStreet = new Map<string, Zone[]>()
  private resultByZone: Map<number, ZoneResult>
  private views: Map<number, View>
  constructor(private readonly data: StreetData, private readonly now: number, private readonly limits: FreshnessLimits) {
    for (const zone of data.zones) { const list = this.zonesByStreet.get(zone.streetId) ?? []; list.push(zone); this.zonesByStreet.set(zone.streetId, list) }
    this.resultByZone = new Map(data.results.map((r) => [r.zoneId, r]))
    this.views = new Map(data.views.map((v) => [v.id, v]))
  }
  summaries(): StreetSummary[] { return this.data.streets.filter((s) => this.zonesByStreet.has(s.id)).map((s) => this.summary(s)) }
  summary(street: Street): StreetSummary {
    const zones = this.zonesByStreet.get(street.id) ?? []
    const cameraIds = new Set(zones.map((z) => this.views.get(z.viewId)?.cameraId).filter((id): id is string => !!id))
    let free = 0, fresh = 0, stale = 0, newest: string | null = null
    for (const zone of zones) {
      const result = this.resultByZone.get(zone.id); if (!result) continue
      const state = freshness(result.capturedAt, this.now, this.limits); if (state === 'expired') continue
      if (state === 'fresh') { fresh++; free += result.spaces } else stale++
      if (!newest || Date.parse(result.capturedAt) > Date.parse(newest)) newest = result.capturedAt
    }
    const positions = [...cameraIds].map((id) => this.data.cameras.get(id)).filter((c): c is CameraInfo => !!c)
    const status: StreetStatus = free > 0 ? 'free' : fresh > 0 ? 'full' : stale > 0 ? 'stale' : 'no_data'
    return {
      id: street.id, name: street.name,
      lat: positions.length ? round(positions.reduce((s, c) => s + c.lat, 0) / positions.length) : null,
      lon: positions.length ? round(positions.reduce((s, c) => s + c.lon, 0) / positions.length) : null,
      freeSpaces: free, status, updatedAt: newest, cameras: cameraIds.size,
    }
  }
  detail(id: string): StreetDetail | null {
    const street = this.data.streets.find((s) => s.id === id); if (!street || !this.zonesByStreet.has(id)) return null
    const groups = new Map<string, StreetEntry>()
    for (const zone of this.zonesByStreet.get(id)!) {
      const result = this.resultByZone.get(zone.id); if (!result) continue
      const state = freshness(result.capturedAt, this.now, this.limits); if (state === 'expired') continue
      const key = `${result.cameraId}:${result.viewId}:${result.frameId}`
      let entry = groups.get(key)
      if (!entry) {
        entry = { cameraId: result.cameraId, cameraName: this.data.cameras.get(result.cameraId)?.name ?? `Camera ${result.cameraId}`, viewId: result.viewId, viewName: this.views.get(result.viewId)?.name ?? '', frameId: result.frameId, frameUrl: frameUrl(result.cameraId, result.frameId), capturedAt: result.capturedAt, freshness: state, freeSpaces: 0, zones: [] }
        groups.set(key, entry)
      }
      entry.freeSpaces += result.spaces
      entry.zones.push({ zoneId: zone.id, name: zone.name, spaces: result.spaces, available: result.available, occupied: result.occupied })
    }
    const entries = [...groups.values()].sort((a, b) => b.freeSpaces - a.freeSpaces || Date.parse(b.capturedAt) - Date.parse(a.capturedAt))
    return { street: this.summary(street), entries }
  }
}
const round = (v: number) => Math.round(v * 1e5) / 1e5
