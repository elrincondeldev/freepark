import type { Mask } from './config.js'
import type { FrameStore } from './frames.js'
import type { Repository, View } from './repository.js'
import { applyHomography } from './vision/matrix.js'
import { bestView, toMatrix, type CachedExemplar, type ViewMatch, type ViewMatcher } from './vision/matcher.js'
import type { Description } from './vision/types.js'

const AUTO_EXEMPLAR_MIN_CONFIDENCE = 0.6
const AUTO_EXEMPLAR_BRIGHTNESS_GAP = 25
export class ViewRegistry {
  private cache = new Map<string, CachedExemplar[]>()
  constructor(private readonly repo: Repository, private readonly store: FrameStore, private readonly matcher: ViewMatcher, private readonly mask: Mask, private readonly maxExemplars = 5) {}
  describe(jpeg: Buffer, blurThreshold = 0, darkThreshold = 0): Promise<Description> { return this.matcher.describe(jpeg, this.mask, blurThreshold, darkThreshold) }
  invalidate(cameraId: string): void { this.cache.delete(cameraId) }
  invalidateAll(): void { this.cache.clear() }
  async exemplars(cameraId: string): Promise<CachedExemplar[]> {
    const cached = this.cache.get(cameraId); if (cached) return [...cached]
    const output: CachedExemplar[] = []
    for (const view of this.repo.listViews(cameraId)) for (const exemplar of this.repo.listExemplars(view.id)) {
      try {
        const jpeg = await this.store.readExemplar(exemplar.framePath)
        const description = await this.matcher.describe(jpeg, this.mask)
        output.push({ viewId: view.id, exemplarId: exemplar.id, isReference: exemplar.isReference, brightness: exemplar.brightness, refHomography: toMatrix(exemplar.refHomography), features: description.features })
      } catch { /* missing or invalid temporary exemplar */ }
    }
    this.cache.set(cameraId, output); return [...output]
  }
  async match(cameraId: string, description: Description): Promise<ViewMatch | null> { return bestView(this.matcher, description.features, await this.exemplars(cameraId)) }
  async maybeLearnExemplar(cameraId: string, match: ViewMatch, jpeg: Buffer, description: Description): Promise<boolean> {
    if (match.confidence < AUTO_EXEMPLAR_MIN_CONFIDENCE) return false
    const light = description.quality.brightness, sameView = (await this.exemplars(cameraId)).filter((e) => e.viewId === match.viewId)
    if (sameView.length >= this.maxExemplars || sameView.some((e) => Math.abs(e.brightness - light) < AUTO_EXEMPLAR_BRIGHTNESS_GAP)) return false
    const relative = await this.store.saveExemplar(match.viewId, jpeg)
    this.repo.addExemplar(match.viewId, relative, light, false, match.homography)
    this.invalidate(cameraId); return true
  }
  async createView(cameraId: string, name: string, jpeg: Buffer): Promise<View> {
    const description = await this.matcher.describe(jpeg, this.mask), view = this.repo.createView(cameraId, name)
    const relative = await this.store.saveExemplar(view.id, jpeg)
    this.repo.addExemplar(view.id, relative, description.quality.brightness, true)
    this.invalidate(cameraId); return view
  }
  async referencePath(viewId: number): Promise<string | null> {
    const exemplar = this.repo.listExemplars(viewId).find((e) => e.isReference)
    return exemplar ? this.store.exemplarPath(exemplar.framePath) : null
  }
  async recaptureReference(view: View, jpeg: Buffer): Promise<boolean> {
    const description = await this.matcher.describe(jpeg, this.mask)
    const oldPath = await this.referencePath(view.id)
    let realigned = false
    if (oldPath) try {
      const oldDescription = await this.matcher.describe(await this.store.readExemplar(this.repo.listExemplars(view.id).find((e) => e.isReference)!.framePath), this.mask)
      const match = await this.matcher.matchPair(oldDescription.features, description.features)
      if (this.matcher.accepts(match)) {
        for (const zone of this.repo.listZones(view.id)) this.repo.updateZone(zone.id, { points: applyHomography(match.homography, zone.points).map(([x, y]) => [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))]) })
        realigned = true
      }
    } catch { /* replace an unreadable old reference */ }
    for (const exemplar of this.repo.listExemplars(view.id)) this.repo.deleteExemplar(exemplar.id)
    await this.store.deleteExemplarFiles(view.id)
    const relative = await this.store.saveExemplar(view.id, jpeg)
    this.repo.addExemplar(view.id, relative, description.quality.brightness, true)
    this.invalidate(view.cameraId); return realigned
  }
  async deleteView(view: View): Promise<void> { this.repo.deleteView(view.id); await this.store.deleteExemplarFiles(view.id); this.invalidate(view.cameraId) }
}
