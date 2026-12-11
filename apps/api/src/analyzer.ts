import type { DetectionBudget } from './budget.js'
import type { Settings } from './config.js'
import { DetectionDisabled, DetectionUnavailable, type Detection, type Detector } from './detection.js'
import type { FrameInfo, Message } from './monitor.js'
import { evaluateZones, FrameGeometry, Smoother } from './occupancy.js'
import type { Repository } from './repository.js'
import type { ResultStore } from './results.js'
import type { ViewRegistry } from './view-registry.js'
import type { Description } from './vision/types.js'

export interface CandidateRecorder { record(cameraId: string, description: Description, jpeg: Buffer): Promise<void> }
export interface AnalyzerDeps { results?: ResultStore; candidates?: CandidateRecorder; budget?: DetectionBudget }

/**
 * Per-image pipeline gated by viewpoint: quality → viewpoint → (only for configured viewpoints)
 * detection → zones. Unknown, ignored or zone-less viewpoints never trigger a detection or change results.
 */
export class Analyzer {
  readonly smoother: Smoother
  private detections = new Map<string, { frameId: string; values: Detection[] }>()
  constructor(private readonly settings: Settings, private readonly repo: Repository, private readonly views: ViewRegistry, private readonly detector: Detector, private readonly deps: AnalyzerDeps = {}) { this.smoother = new Smoother(settings.availableConfirmFrames) }
  forgetDetections = (cameraId: string): void => { this.detections.delete(cameraId) }
  private message(frame: FrameInfo, status: string, extra: Message = {}): Message {
    return { type: 'analysis', cameraId: frame.cameraId, frameId: frame.frameId, capturedAt: frame.capturedAt, analysedAt: new Date().toISOString(), status, viewId: null, viewName: null, viewConfidence: null, vehicles: [], zones: [], totalAvailable: null, ...extra }
  }
  /** Cached per frame; a new detection must first fit in the hourly budget. */
  private async detect(frame: FrameInfo): Promise<Detection[] | 'budget_exhausted'> {
    const cached = this.detections.get(frame.cameraId); if (cached?.frameId === frame.frameId) return cached.values
    if (this.deps.budget && !this.deps.budget.tryAcquire(frame.cameraId)) return 'budget_exhausted'
    try {
      const values = await this.detector.detect(frame.data); this.detections.set(frame.cameraId, { frameId: frame.frameId, values }); return values
    } catch (error) {
      if (error instanceof DetectionDisabled) this.deps.budget?.refund(frame.cameraId)
      throw error
    }
  }
  async analyze(frame: FrameInfo): Promise<Message> {
    const description = await this.views.describe(frame.data, this.settings.blurThreshold, this.settings.darkThreshold)
    if (!description.quality.ok) return this.message(frame, 'low_quality', { qualityReason: description.quality.reason })
    const match = await this.views.match(frame.cameraId, description)
    if (!match) {
      await this.deps.candidates?.record(frame.cameraId, description, frame.data)
      return this.message(frame, 'unknown_view')
    }
    const view = this.repo.getView(match.viewId)
    const viewFields: Message = { viewId: match.viewId, viewName: view?.name ?? null, viewConfidence: match.confidence }
    if (!view || view.ignored) return this.message(frame, 'ignored_view', viewFields)
    const zones = this.repo.listZones(match.viewId)
    if (!zones.length) return this.message(frame, 'view_without_zones', viewFields)
    let detections: Detection[]
    try {
      const detected = await this.detect(frame)
      if (detected === 'budget_exhausted') return this.message(frame, 'budget_exhausted', viewFields)
      detections = detected
    } catch (error) {
      if (error instanceof DetectionDisabled) return this.message(frame, 'analysis_disabled', { reason: error.message, ...viewFields })
      if (error instanceof DetectionUnavailable) return this.message(frame, 'analysis_unavailable', { reason: error.message, ...viewFields })
      throw error
    }
    const lengths = new Map(zones.map((z) => [z.id, this.repo.lengthSamples(z.id)]))
    const { results, vehicleZones } = evaluateZones(zones, lengths, match.homography, detections, new FrameGeometry(description.width, description.height), this.smoother, this.settings.gapMargin)
    for (const result of results) this.repo.addLengthSamples(result.zoneId, result.lengthSamples)
    this.deps.results?.writeZoneResults({ cameraId: frame.cameraId, viewId: match.viewId, frameId: frame.frameId, capturedAt: frame.capturedAt }, results.map((r) => ({ zoneId: r.zoneId, spaces: r.spaces, available: r.available, occupied: r.occupied })))
    await this.views.maybeLearnExemplar(frame.cameraId, match, frame.data, description)
    const vehicles = detections.map((d, i) => ({ box: d.box.map((v) => Math.round(v * 10000) / 10000), cls: d.cls, conf: Math.round(d.conf * 1000) / 1000, zoneId: vehicleZones[i] }))
    return this.message(frame, 'ok', { vehicles, zones: results.map((r) => ({ zoneId: r.zoneId, name: r.name, occupied: r.occupied, available: r.available, spaces: r.spaces })), totalAvailable: results.reduce((sum, r) => sum + r.spaces, 0), ...viewFields })
  }
}
