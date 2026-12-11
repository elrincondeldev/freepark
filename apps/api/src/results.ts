import { bumpMeta, getMeta, setMeta, type Db } from './db.js'
import type { Point } from './repository.js'

export interface ZoneResultInput { zoneId: number; spaces: number; available: { polygon: Point[]; spaces: number }[]; occupied: { polygon: Point[] }[] }
export interface ZoneResult extends ZoneResultInput { cameraId: string; viewId: number; frameId: string; capturedAt: string; analysedAt: string; seq: number }
export interface CameraStatus { cameraId: string; online: boolean | null; status: string | null; reason: string | null; viewId: number | null; lastFrameId: string | null; lastCapturedAt: string | null; lastMatchedAt: string | null; updatedAt: string }
export interface CameraStatusPatch { online?: boolean; status?: string | null; reason?: string | null; viewId?: number | null; lastFrameId?: string; lastCapturedAt?: string; lastMatchedAt?: string }
export interface ReanalyseRequest { id: number; cameraId: string; fresh: boolean }

interface ResultRow { zone_id: number; camera_id: string; view_id: number; frame_id: string; captured_at: string; analysed_at: string; spaces: number; available: string; occupied: string; seq: number }
interface StatusRow { camera_id: string; online: number | null; status: string | null; reason: string | null; view_id: number | null; last_frame_id: string | null; last_captured_at: string | null; last_matched_at: string | null; updated_at: string }
const toResult = (r: ResultRow): ZoneResult => ({ zoneId: r.zone_id, cameraId: r.camera_id, viewId: r.view_id, frameId: r.frame_id, capturedAt: r.captured_at, analysedAt: r.analysed_at, spaces: r.spaces, available: JSON.parse(r.available) as ZoneResult['available'], occupied: JSON.parse(r.occupied) as ZoneResult['occupied'], seq: r.seq })
const toStatus = (r: StatusRow): CameraStatus => ({ cameraId: r.camera_id, online: r.online === null ? null : !!r.online, status: r.status, reason: r.reason, viewId: r.view_id, lastFrameId: r.last_frame_id, lastCapturedAt: r.last_captured_at, lastMatchedAt: r.last_matched_at, updatedAt: r.updated_at })

/** Published zone results, camera status and the signals the worker and API exchange through SQLite. */
export class ResultStore {
  constructor(readonly db: Db) {}

  /** Writes the results of one analysed frame; every row gets a new, increasing `seq`. */
  writeZoneResults(frame: { cameraId: string; viewId: number; frameId: string; capturedAt: string }, results: ZoneResultInput[]): void {
    if (!results.length) return
    const analysedAt = new Date().toISOString()
    const upsert = this.db.prepare(`INSERT INTO zone_results (zone_id, camera_id, view_id, frame_id, captured_at, analysed_at, spaces, available, occupied, seq)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM zones WHERE id = ?)
      ON CONFLICT(zone_id) DO UPDATE SET camera_id = excluded.camera_id, view_id = excluded.view_id, frame_id = excluded.frame_id, captured_at = excluded.captured_at,
        analysed_at = excluded.analysed_at, spaces = excluded.spaces, available = excluded.available, occupied = excluded.occupied, seq = excluded.seq`)
    this.db.transaction(() => {
      for (const r of results) upsert.run(r.zoneId, frame.cameraId, frame.viewId, frame.frameId, frame.capturedAt, analysedAt, r.spaces, JSON.stringify(r.available), JSON.stringify(r.occupied), bumpMeta(this.db, 'seq'), r.zoneId)
    }).immediate()
  }
  allResults(): ZoneResult[] { return (this.db.prepare('SELECT * FROM zone_results').all() as ResultRow[]).map(toResult) }
  /** Frame IDs of a camera that published results still point to; they must not be pruned. */
  referencedFrames(cameraId: string): Set<string> {
    return new Set((this.db.prepare('SELECT DISTINCT frame_id FROM zone_results WHERE camera_id = ?').all(cameraId) as { frame_id: string }[]).map((r) => r.frame_id))
  }
  seq(): number { return Number(getMeta(this.db, 'seq') ?? 0) }

  updateCamera(cameraId: string, patch: CameraStatusPatch): void {
    const old = this.camera(cameraId), now = new Date().toISOString()
    const next = {
      online: patch.online ?? old?.online ?? null, status: patch.status !== undefined ? patch.status : old?.status ?? null, reason: patch.reason !== undefined ? patch.reason : old?.reason ?? null,
      viewId: patch.viewId !== undefined ? patch.viewId : old?.viewId ?? null, lastFrameId: patch.lastFrameId ?? old?.lastFrameId ?? null, lastCapturedAt: patch.lastCapturedAt ?? old?.lastCapturedAt ?? null, lastMatchedAt: patch.lastMatchedAt ?? old?.lastMatchedAt ?? null,
    }
    this.db.prepare(`INSERT INTO camera_status (camera_id, online, status, reason, view_id, last_frame_id, last_captured_at, last_matched_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(camera_id) DO UPDATE SET online = excluded.online, status = excluded.status, reason = excluded.reason, view_id = excluded.view_id, last_frame_id = excluded.last_frame_id,
        last_captured_at = excluded.last_captured_at, last_matched_at = excluded.last_matched_at, updated_at = excluded.updated_at`)
      .run(cameraId, next.online === null ? null : next.online ? 1 : 0, next.status, next.reason, next.viewId, next.lastFrameId, next.lastCapturedAt, next.lastMatchedAt, now)
  }
  camera(cameraId: string): CameraStatus | undefined { const row = this.db.prepare('SELECT * FROM camera_status WHERE camera_id = ?').get(cameraId) as StatusRow | undefined; return row && toStatus(row) }
  cameras(): CameraStatus[] { return (this.db.prepare('SELECT * FROM camera_status ORDER BY camera_id').all() as StatusRow[]).map(toStatus) }

  configVersion(): number { return Number(getMeta(this.db, 'config_version') ?? 0) }
  bumpConfig(): number { return bumpMeta(this.db, 'config_version') }

  writeHeartbeat(info: { monitored: number; detectionEnabled: boolean; budgetPerHour: number }, at = Date.now()): void {
    this.db.transaction(() => {
      setMeta(this.db, 'heartbeat', String(at)); setMeta(this.db, 'monitored', String(info.monitored))
      setMeta(this.db, 'detection_enabled', info.detectionEnabled ? '1' : '0'); setMeta(this.db, 'budget_per_hour', String(info.budgetPerHour))
    })()
  }
  heartbeat(): { at: number | null; monitored: number; detectionEnabled: boolean; budgetPerHour: number } {
    const at = getMeta(this.db, 'heartbeat')
    return { at: at ? Number(at) : null, monitored: Number(getMeta(this.db, 'monitored') ?? 0), detectionEnabled: getMeta(this.db, 'detection_enabled') === '1', budgetPerHour: Number(getMeta(this.db, 'budget_per_hour') ?? 0) }
  }

  requestReanalysis(cameraId: string, fresh: boolean): void {
    this.db.prepare('INSERT INTO requests (camera_id, fresh, created_at) VALUES (?, ?, ?)').run(cameraId, fresh ? 1 : 0, new Date().toISOString())
  }
  /** Returns and deletes pending reanalysis requests. */
  takeRequests(): ReanalyseRequest[] {
    return this.db.transaction(() => {
      const rows = this.db.prepare('SELECT id, camera_id, fresh FROM requests ORDER BY id').all() as { id: number; camera_id: string; fresh: number }[]
      if (rows.length) this.db.prepare(`DELETE FROM requests WHERE id <= ?`).run(rows.at(-1)!.id)
      return rows.map((r) => ({ id: r.id, cameraId: r.camera_id, fresh: !!r.fresh }))
    }).immediate()
  }
}
