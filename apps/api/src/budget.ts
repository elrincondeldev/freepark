import type { Db } from './db.js'

const HOUR = 3_600_000
const RETENTION = 48 * HOUR

export interface Usage { lastHour: number; last24h: number; budgetPerHour: number; perCamera: { cameraId: string; count: number }[] }

/** Rolling one-hour cap on vehicle detections, recorded in SQLite so the API can report usage. */
export class DetectionBudget {
  private lastPrune = 0
  constructor(private readonly db: Db, readonly maxPerHour: number, private readonly clock: () => number = Date.now) {}

  /** Records a detection and returns true when the last hour is still under the cap. */
  tryAcquire(cameraId: string): boolean {
    const now = this.clock()
    if (now - this.lastPrune > HOUR) { this.db.prepare('DELETE FROM detections WHERE at < ?').run(now - RETENTION); this.lastPrune = now }
    return this.db.transaction(() => {
      if (this.count(now - HOUR) >= this.maxPerHour) return false
      this.db.prepare('INSERT INTO detections (camera_id, at) VALUES (?, ?)').run(cameraId, now)
      return true
    }).immediate()
  }
  /** Gives back the most recent grant for a camera, for detections that never reached the model. */
  refund(cameraId: string): void {
    this.db.prepare('DELETE FROM detections WHERE id = (SELECT MAX(id) FROM detections WHERE camera_id = ?)').run(cameraId)
  }
  usage(): Usage {
    const now = this.clock()
    const perCamera = this.db.prepare('SELECT camera_id AS cameraId, COUNT(*) AS count FROM detections WHERE at >= ? GROUP BY camera_id ORDER BY count DESC, camera_id').all(now - 24 * HOUR) as { cameraId: string; count: number }[]
    return { lastHour: this.count(now - HOUR), last24h: this.count(now - 24 * HOUR), budgetPerHour: this.maxPerHour, perCamera }
  }
  private count(since: number): number { return (this.db.prepare('SELECT COUNT(*) AS n FROM detections WHERE at >= ?').get(since) as { n: number }).n }
}
