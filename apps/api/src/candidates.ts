import type { CandidateRecorder } from './analyzer.js'
import type { Mask } from './config.js'
import type { Db } from './db.js'
import type { FrameStore } from './frames.js'
import type { ViewMatcher } from './vision/matcher.js'
import type { Description, Features } from './vision/types.js'

export interface Candidate { id: number; cameraId: string; imagePath: string; sightings: number; firstSeen: string; lastSeen: string }
interface Row { id: number; camera_id: string; image_path: string; sightings: number; first_seen: string; last_seen: string }
const toCandidate = (r: Row): Candidate => ({ id: r.id, cameraId: r.camera_id, imagePath: r.image_path, sightings: r.sightings, firstSeen: r.first_seen, lastSeen: r.last_seen })

/**
 * Unknown-viewpoint images queued for administrators. Images that match each other form one
 * candidate (newest image kept, sightings counted); the least recently seen is evicted at the cap.
 */
export class CandidateStore implements CandidateRecorder {
  /** Features per candidate, keyed by `id:lastSeen` so another process's changes are picked up. */
  private features = new Map<string, Features>()
  constructor(private readonly db: Db, private readonly store: FrameStore, private readonly matcher: ViewMatcher, private readonly mask: Mask, private readonly maxPerCamera: number, private readonly clock: () => Date = () => new Date()) {}

  list(cameraId: string): Candidate[] { return (this.db.prepare('SELECT * FROM candidates WHERE camera_id = ? ORDER BY last_seen DESC, id DESC').all(cameraId) as Row[]).map(toCandidate) }
  get(id: number): Candidate | undefined { const row = this.db.prepare('SELECT * FROM candidates WHERE id = ?').get(id) as Row | undefined; return row && toCandidate(row) }
  counts(): Map<string, number> { return new Map((this.db.prepare('SELECT camera_id AS id, COUNT(*) AS n FROM candidates GROUP BY camera_id').all() as { id: string; n: number }[]).map((r) => [r.id, r.n])) }
  async remove(id: number): Promise<boolean> {
    const candidate = this.get(id); if (!candidate) return false
    this.db.prepare('DELETE FROM candidates WHERE id = ?').run(id)
    if (candidate.imagePath) await this.store.deleteCandidateFile(candidate.imagePath)
    return true
  }
  async read(candidate: Candidate): Promise<Buffer> { return this.store.readExemplar(candidate.imagePath) }

  async record(cameraId: string, description: Description, jpeg: Buffer): Promise<void> {
    const now = this.clock().toISOString()
    for (const candidate of this.list(cameraId)) {
      const features = await this.featuresOf(candidate)
      if (!features || !this.matcher.accepts(await this.matcher.matchPair(features, description.features))) continue
      await this.store.saveCandidate(candidate.id, jpeg)
      this.db.prepare('UPDATE candidates SET sightings = sightings + 1, last_seen = ? WHERE id = ?').run(now, candidate.id)
      this.features.set(`${candidate.id}:${now}`, description.features)
      return
    }
    const existing = this.list(cameraId)
    for (const old of existing.slice(this.maxPerCamera - 1)) await this.remove(old.id)
    const id = Number(this.db.prepare("INSERT INTO candidates (camera_id, image_path, sightings, first_seen, last_seen) VALUES (?, '', 1, ?, ?)").run(cameraId, now, now).lastInsertRowid)
    const relative = await this.store.saveCandidate(id, jpeg)
    this.db.prepare('UPDATE candidates SET image_path = ? WHERE id = ?').run(relative, id)
    this.features.set(`${id}:${now}`, description.features)
  }

  private async featuresOf(candidate: Candidate): Promise<Features | null> {
    const key = `${candidate.id}:${candidate.lastSeen}`, cached = this.features.get(key)
    if (cached) return cached
    try {
      const features = (await this.matcher.describe(await this.read(candidate), this.mask)).features
      for (const k of this.features.keys()) if (k.startsWith(`${candidate.id}:`)) this.features.delete(k)
      this.features.set(key, features); return features
    } catch { return null }
  }
}
