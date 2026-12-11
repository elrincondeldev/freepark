import { normalizeCameraId } from './camera-ids.js'
import { openDatabase, type Db } from './db.js'

export const MAX_LENGTH_SAMPLES = 60
export type Point = [number, number]
export interface View { id: number; cameraId: string; name: string; ignored: boolean; createdAt: string }
export interface Exemplar { id: number; viewId: number; framePath: string; isReference: boolean; brightness: number; refHomography: number[][] | null }
export interface Zone { id: number; viewId: number; streetId: string; street: string; name: string; points: Point[]; bandNear: number; bandFar: number; minGapCars: number | null; updatedAt: string }
export interface Street { id: string; name: string }
export interface Snapshot {
  views: { id: number; camera_id: string; name: string; created_at: string; ignored?: boolean }[]
  exemplars: { id: number; view_id: number; frame_path: string; is_reference: boolean; brightness: number; ref_homography: number[][] | null }[]
  zones: { id: number; view_id: number; name: string; street?: string; points: Point[]; band_near: number; band_far: number; min_gap_cars: number | null; updated_at: string }[]
  samples: Record<string, [number, number][]>
}
const now = () => new Date().toISOString()

/** Stable street identifier: lowercase, accents removed, non-alphanumerics collapsed to dashes. */
export function streetSlug(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}
export function cleanStreetName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, ' ')
  if (!name || name.length > 80 || !streetSlug(name)) throw new Error('invalid street name')
  return name
}

interface ViewRow { id: number; camera_id: string; name: string; ignored: number; created_at: string }
interface ExemplarRow { id: number; view_id: number; frame_path: string; is_reference: number; brightness: number; ref_homography: string | null }
interface ZoneRow { id: number; view_id: number; street_id: string; street: string; name: string; points: string; band_near: number; band_far: number; min_gap_cars: number | null; updated_at: string }
const toView = (r: ViewRow): View => ({ id: r.id, cameraId: r.camera_id, name: r.name, ignored: !!r.ignored, createdAt: r.created_at })
const toExemplar = (r: ExemplarRow): Exemplar => ({ id: r.id, viewId: r.view_id, framePath: r.frame_path, isReference: !!r.is_reference, brightness: r.brightness, refHomography: r.ref_homography ? JSON.parse(r.ref_homography) as number[][] : null })
const toZone = (r: ZoneRow): Zone => ({ id: r.id, viewId: r.view_id, streetId: r.street_id, street: r.street, name: r.name, points: JSON.parse(r.points) as Point[], bandNear: r.band_near, bandFar: r.band_far, minGapCars: r.min_gap_cars, updatedAt: r.updated_at })
const ZONE_SELECT = 'SELECT z.*, s.name AS street FROM zones z JOIN streets s ON s.id = z.street_id'

/** Viewpoints, exemplars, zones, streets and learned spacing, persisted in SQLite. */
export class Repository {
  constructor(readonly db: Db = openDatabase()) {}

  createView(cameraId: string, name: string, ignored = false): View {
    const created = now(), info = this.db.prepare('INSERT INTO views (camera_id, name, ignored, created_at) VALUES (?, ?, ?, ?)').run(normalizeCameraId(cameraId), name, ignored ? 1 : 0, created)
    return { id: Number(info.lastInsertRowid), cameraId: normalizeCameraId(cameraId), name, ignored, createdAt: created }
  }
  getView(id: number): View | undefined { const row = this.db.prepare('SELECT * FROM views WHERE id = ?').get(id) as ViewRow | undefined; return row && toView(row) }
  listViews(cameraId: string): View[] { return (this.db.prepare('SELECT * FROM views WHERE camera_id = ? ORDER BY id').all(cameraId) as ViewRow[]).map(toView) }
  allViews(): View[] { return (this.db.prepare('SELECT * FROM views ORDER BY id').all() as ViewRow[]).map(toView) }
  renameView(id: number, name: string): View | undefined {
    this.db.prepare('UPDATE views SET name = ? WHERE id = ?').run(name, id); return this.getView(id)
  }
  setIgnored(id: number, ignored: boolean): View | undefined {
    this.db.prepare('UPDATE views SET ignored = ? WHERE id = ?').run(ignored ? 1 : 0, id); return this.getView(id)
  }
  deleteView(id: number): boolean {
    return this.db.transaction(() => {
      const deleted = this.db.prepare('DELETE FROM views WHERE id = ?').run(id).changes > 0
      if (deleted) this.pruneStreets()
      return deleted
    })()
  }
  addExemplar(viewId: number, framePath: string, brightness: number, isReference = false, refHomography: number[][] | null = null): Exemplar {
    if (!this.getView(viewId)) throw new Error('view not found')
    return this.db.transaction(() => {
      if (isReference) this.db.prepare('UPDATE exemplars SET is_reference = 0 WHERE view_id = ?').run(viewId)
      const info = this.db.prepare('INSERT INTO exemplars (view_id, frame_path, is_reference, brightness, ref_homography) VALUES (?, ?, ?, ?, ?)').run(viewId, framePath, isReference ? 1 : 0, brightness, refHomography ? JSON.stringify(refHomography) : null)
      return { id: Number(info.lastInsertRowid), viewId, framePath, brightness, isReference, refHomography }
    })()
  }
  listExemplars(viewId: number): Exemplar[] {
    return (this.db.prepare('SELECT * FROM exemplars WHERE view_id = ? ORDER BY is_reference DESC, id').all(viewId) as ExemplarRow[]).map(toExemplar)
  }
  deleteExemplar(id: number): void { this.db.prepare('DELETE FROM exemplars WHERE id = ?').run(id) }
  allExemplarPaths(): Set<string> { return new Set((this.db.prepare('SELECT frame_path FROM exemplars').all() as { frame_path: string }[]).map((r) => r.frame_path)) }

  /** Returns the street for a name, creating it if needed; names differing only in case/accents share one street. */
  ensureStreet(rawName: string): Street {
    const name = cleanStreetName(rawName), id = streetSlug(name)
    this.db.prepare('INSERT INTO streets (id, name) VALUES (?, ?) ON CONFLICT(id) DO NOTHING').run(id, name)
    return this.db.prepare('SELECT id, name FROM streets WHERE id = ?').get(id) as Street
  }
  streets(): Street[] { return this.db.prepare('SELECT id, name FROM streets ORDER BY name').all() as Street[] }
  suggestStreets(query: string, limit = 10): Street[] {
    const slug = streetSlug(query)
    return this.db.prepare("SELECT id, name FROM streets WHERE id LIKE ? ESCAPE '\\' ORDER BY name LIMIT ?").all(`%${slug.replace(/[%_\\]/g, '\\$&')}%`, limit) as Street[]
  }
  private pruneStreets(): void { this.db.prepare('DELETE FROM streets WHERE id NOT IN (SELECT DISTINCT street_id FROM zones)').run() }

  createZone(viewId: number, name: string, points: Point[], bandNear: number, bandFar: number, minGapCars: number | null = null, street: string = name): Zone {
    if (!this.getView(viewId)) throw new Error('view not found')
    return this.db.transaction(() => {
      const streetRow = this.ensureStreet(street), updated = now()
      const info = this.db.prepare('INSERT INTO zones (view_id, street_id, name, points, band_near, band_far, min_gap_cars, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(viewId, streetRow.id, name, JSON.stringify(points), bandNear, bandFar, minGapCars, updated)
      return this.getZone(Number(info.lastInsertRowid))!
    })()
  }
  getZone(id: number): Zone | undefined { const row = this.db.prepare(`${ZONE_SELECT} WHERE z.id = ?`).get(id) as ZoneRow | undefined; return row && toZone(row) }
  listZones(viewId: number): Zone[] { return (this.db.prepare(`${ZONE_SELECT} WHERE z.view_id = ? ORDER BY z.id`).all(viewId) as ZoneRow[]).map(toZone) }
  allZones(): Zone[] { return (this.db.prepare(`${ZONE_SELECT} ORDER BY z.id`).all() as ZoneRow[]).map(toZone) }
  updateZone(id: number, fields: Partial<Pick<Zone, 'name' | 'points' | 'bandNear' | 'bandFar' | 'minGapCars'>> & { street?: string }): Zone | undefined {
    const old = this.getZone(id); if (!old) return undefined
    return this.db.transaction(() => {
      const streetId = fields.street !== undefined ? this.ensureStreet(fields.street).id : old.streetId
      const next = { ...old, ...fields }
      if (fields.points) this.db.prepare('DELETE FROM length_samples WHERE zone_id = ?').run(id)
      this.db.prepare('UPDATE zones SET street_id = ?, name = ?, points = ?, band_near = ?, band_far = ?, min_gap_cars = ?, updated_at = ? WHERE id = ?')
        .run(streetId, next.name, JSON.stringify(next.points), next.bandNear, next.bandFar, next.minGapCars, now(), id)
      this.pruneStreets()
      return this.getZone(id)
    })()
  }
  deleteZone(id: number): boolean {
    return this.db.transaction(() => {
      const deleted = this.db.prepare('DELETE FROM zones WHERE id = ?').run(id).changes > 0
      if (deleted) this.pruneStreets()
      return deleted
    })()
  }
  addLengthSamples(zoneId: number, samples: [number, number][]): void {
    if (!samples.length || !this.getZone(zoneId)) return
    const merged = [...this.lengthSamples(zoneId), ...samples].slice(-MAX_LENGTH_SAMPLES)
    this.db.prepare('INSERT INTO length_samples (zone_id, samples) VALUES (?, ?) ON CONFLICT(zone_id) DO UPDATE SET samples = excluded.samples').run(zoneId, JSON.stringify(merged))
  }
  lengthSamples(zoneId: number): [number, number][] {
    const row = this.db.prepare('SELECT samples FROM length_samples WHERE zone_id = ?').get(zoneId) as { samples: string } | undefined
    return row ? JSON.parse(row.samples) as [number, number][] : []
  }

  export(): Snapshot {
    const samples = this.db.prepare('SELECT zone_id, samples FROM length_samples').all() as { zone_id: number; samples: string }[]
    return {
      views: this.allViews().map((v) => ({ id: v.id, camera_id: v.cameraId, name: v.name, created_at: v.createdAt, ignored: v.ignored })),
      exemplars: (this.db.prepare('SELECT * FROM exemplars ORDER BY id').all() as ExemplarRow[]).map(toExemplar).map((e) => ({ id: e.id, view_id: e.viewId, frame_path: e.framePath, is_reference: e.isReference, brightness: e.brightness, ref_homography: e.refHomography })),
      zones: this.allZones().map((z) => ({ id: z.id, view_id: z.viewId, name: z.name, street: z.street, points: z.points, band_near: z.bandNear, band_far: z.bandFar, min_gap_cars: z.minGapCars, updated_at: z.updatedAt })),
      samples: Object.fromEntries(samples.map((r) => [String(r.zone_id), JSON.parse(r.samples) as [number, number][]])),
    }
  }
  /** Replaces the whole configuration atomically; throws (changing nothing) on invalid data. */
  restore(data: Snapshot): void {
    if (new Set(data.views.map((v) => v.id)).size !== data.views.length ||
        new Set(data.exemplars.map((e) => e.id)).size !== data.exemplars.length ||
        new Set(data.zones.map((z) => z.id)).size !== data.zones.length) throw new Error('snapshot contains duplicate ids')
    const viewIds = new Set(data.views.map((v) => v.id))
    if (data.exemplars.some((e) => !viewIds.has(e.view_id)) || data.zones.some((z) => !viewIds.has(z.view_id))) throw new Error('snapshot contains orphan records')
    const views = data.views.map((v) => ({ ...v, camera_id: normalizeCameraId(v.camera_id) }))
    this.db.transaction(() => {
      this.db.exec('DELETE FROM zone_results; DELETE FROM length_samples; DELETE FROM zones; DELETE FROM exemplars; DELETE FROM views; DELETE FROM streets;')
      const insertView = this.db.prepare('INSERT INTO views (id, camera_id, name, ignored, created_at) VALUES (?, ?, ?, ?, ?)')
      for (const v of views) insertView.run(v.id, v.camera_id, v.name, v.ignored ? 1 : 0, v.created_at)
      const insertExemplar = this.db.prepare('INSERT INTO exemplars (id, view_id, frame_path, is_reference, brightness, ref_homography) VALUES (?, ?, ?, ?, ?, ?)')
      for (const e of data.exemplars) insertExemplar.run(e.id, e.view_id, e.frame_path, e.is_reference ? 1 : 0, e.brightness, e.ref_homography ? JSON.stringify(e.ref_homography) : null)
      const insertZone = this.db.prepare('INSERT INTO zones (id, view_id, street_id, name, points, band_near, band_far, min_gap_cars, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      for (const z of data.zones) insertZone.run(z.id, z.view_id, this.ensureStreet(z.street ?? z.name).id, z.name, JSON.stringify(z.points), z.band_near, z.band_far, z.min_gap_cars, z.updated_at)
      const zoneIds = new Set(data.zones.map((z) => z.id)), insertSamples = this.db.prepare('INSERT INTO length_samples (zone_id, samples) VALUES (?, ?)')
      for (const [id, values] of Object.entries(data.samples)) if (zoneIds.has(Number(id))) insertSamples.run(Number(id), JSON.stringify(values.slice(-MAX_LENGTH_SAMPLES)))
    })()
  }
}
