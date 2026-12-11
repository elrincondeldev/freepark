import sharp from 'sharp'
import { normalizeCameraId } from './camera-ids.js'
import { cleanStreetName, Repository, type Point, type Snapshot } from './repository.js'

/** Export format version written by `GET /api/admin/export`. Older browser snapshots (no version) are accepted too. */
export const EXPORT_FORMAT = 'freepark-config'
export const EXPORT_VERSION = 2
const MAX_IMAGE_BYTES = 2 * 1024 * 1024
export type PortableSnapshot = Omit<Snapshot, 'exemplars'> & { format: string; version: number; exemplars: (Omit<Snapshot['exemplars'][number], 'frame_path'> & { image: string })[] }

const record = (value: unknown): Record<string, unknown> => { if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('record must be an object'); return value as Record<string, unknown> }
const array = (value: unknown, max: number): unknown[] => { if (!Array.isArray(value) || value.length > max) throw new Error('invalid array'); return value }
const id = (value: unknown) => { if (!Number.isSafeInteger(value) || Number(value) <= 0) throw new Error('invalid id'); return Number(value) }
const text = (value: unknown, max = 80) => { if (typeof value !== 'string' || !value.length || value.length > max) throw new Error('invalid text'); return value }
const finite = (value: unknown, min = -Infinity, max = Infinity) => { if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error('invalid number'); return value }
const points = (value: unknown): Point[] => array(value, 64).map((raw) => { const p = array(raw, 2); if (p.length !== 2) throw new Error('invalid point'); return [finite(p[0], 0, 1), finite(p[1], 0, 1)] })
function matrix(value: unknown): number[][] | null { if (value == null) return null; const rows = array(value, 3); if (rows.length !== 3 || rows.some((r) => !Array.isArray(r) || r.length !== 3)) throw new Error('homography must be 3x3'); return rows.map((r) => (r as unknown[]).map((v) => finite(v))) }

/**
 * Validates an imported configuration: the current export, a legacy browser snapshot
 * (`GET /api/state` output) or the browser's stored `{ generation, snapshot }` wrapper.
 * Zones without a street join a street named after the zone. Throws on any invalid record.
 */
export async function validateSnapshot(raw: unknown): Promise<{ snapshot: Snapshot; images: Buffer[] }> {
  let body = record(raw)
  if ('snapshot' in body && !('views' in body)) body = record(body.snapshot)
  const views = array(body.views, 500).map((v) => {
    const r = record(v), cameraId = text(r.camera_id, 26)
    if (normalizeCameraId(cameraId) !== cameraId) throw new Error('camera id is not normalized')
    return { id: id(r.id), camera_id: cameraId, name: text(r.name), created_at: text(r.created_at, 64), ignored: r.ignored === true }
  })
  const images: Buffer[] = [], exemplars: Snapshot['exemplars'] = []
  for (const rawExemplar of array(body.exemplars, 2500)) {
    const r = record(rawExemplar)
    if (typeof r.image !== 'string' || !r.image.length || r.image.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(r.image)) throw new Error('invalid exemplar image')
    const image = Buffer.from(r.image, 'base64'); if (!image.length || image.length > MAX_IMAGE_BYTES) throw new Error('invalid exemplar image size')
    await sharp(image, { limitInputPixels: 4096 * 4096 }).metadata(); images.push(image)
    exemplars.push({ id: id(r.id), view_id: id(r.view_id), frame_path: '', is_reference: r.is_reference === true, brightness: finite(r.brightness, 0, 255), ref_homography: matrix(r.ref_homography) })
  }
  const zones = array(body.zones, 5000).map((z) => {
    const r = record(z), zonePoints = points(r.points); if (zonePoints.length < 2) throw new Error('a zone needs at least two points')
    const name = text(r.name)
    return { id: id(r.id), view_id: id(r.view_id), name, street: cleanStreetName(r.street == null ? name : text(r.street)), points: zonePoints, band_near: finite(r.band_near, Number.MIN_VALUE, 0.25), band_far: finite(r.band_far, Number.MIN_VALUE, 0.25), min_gap_cars: r.min_gap_cars == null ? null : finite(r.min_gap_cars, 0.8, 5), updated_at: text(r.updated_at, 64) }
  })
  const samples: Snapshot['samples'] = {}
  for (const [key, rawSamples] of Object.entries(record(body.samples ?? {}))) samples[key] = array(rawSamples, 60).map((raw) => { const pair = array(raw, 2); if (pair.length !== 2) throw new Error('invalid length samples'); return [finite(pair[0], 0, 1), finite(pair[1], Number.MIN_VALUE)] })
  const snapshot = { views, exemplars, zones, samples }
  new Repository().restore(snapshot)
  return { snapshot, images }
}
