import { makeFrameId, type FrameStore } from './frames.js'
import type { SourceFetcher } from './source.js'
import type { Limiter } from './rate-limit.js'

export interface FrameInfo { cameraId: string; frameId: string; capturedAt: string; data: Buffer }
export type Message = Record<string, unknown>
export type Emit = (cameraId: string, message: Message) => Promise<void>
export type Analyze = (frame: FrameInfo) => Promise<Message>
export interface CameraState { lastModified: string | null; sha256: string | null; frameMessage: Message | null; analysisMessage: Message | null; online: boolean; lastError: string | null }
export const initialCameraState = (): CameraState => ({ lastModified: null, sha256: null, frameMessage: null, analysisMessage: null, online: true, lastError: null })
export const frameMessage = (frame: FrameInfo): Message => ({ type: 'frame', cameraId: frame.cameraId, frameId: frame.frameId, capturedAt: frame.capturedAt, url: `/api/cameras/${frame.cameraId}/frames/${frame.frameId}.jpg` })
export const statusMessage = (cameraId: string, state: CameraState): Message => ({ type: 'camera_status', cameraId, online: state.online, ...(state.lastError ? { lastError: state.lastError } : {}) })
export interface MonitorConfig {
  pollInterval: number; maxBackoff: number; offlineAfterFailures: number
  /** Current base interval in seconds (active or idle); defaults to `pollInterval`. */
  interval?: () => number
  /** Shared limiter every source request must pass. */
  limiter?: Limiter
  /** Seconds to wait before the first poll, to spread cameras over time. */
  initialDelay?: number
}
export interface MonitorLike { start(): void; stop(): Promise<void>; requeueLatest(fresh?: boolean): boolean }
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => { const timer = setTimeout(resolve, ms); signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('aborted')) }, { once: true }) })
}
export class CameraMonitor implements MonitorLike {
  failures = 0
  polls = 0
  private pending: FrameInfo | null = null
  private lastFrame: FrameInfo | null = null
  private wakeup: (() => void) | null = null
  private abort: AbortController | null = null
  private tasks: Promise<void>[] = []
  constructor(readonly cameraId: string, private readonly fetcher: SourceFetcher, private readonly store: FrameStore, private readonly analyze: Analyze, private readonly emit: Emit, readonly state: CameraState, private readonly config: MonitorConfig, private readonly forgetDetections?: (cameraId: string) => void) {}
  start(): void { if (this.abort) return; this.abort = new AbortController(); const signal = this.abort.signal; this.tasks = [this.pollLoop(signal), this.analysisLoop(signal)] }
  async stop(): Promise<void> { this.abort?.abort(); this.wakeup?.(); await Promise.all(this.tasks); this.tasks = []; this.abort = null }
  nextDelay(): number {
    const base = this.config.interval?.() ?? this.config.pollInterval
    return !this.failures ? base : Math.max(base, Math.min(this.config.pollInterval * 2 ** (this.failures - 1), this.config.maxBackoff))
  }
  async pollOnce(signal?: AbortSignal): Promise<void> {
    this.polls++
    try {
      await this.config.limiter?.take(signal)
      const fetched = await this.fetcher.fetch(this.cameraId, this.state.lastModified, this.state.sha256)
      this.failures = 0
      if (!this.state.online) { this.state.online = true; this.state.lastError = null; await this.emit(this.cameraId, statusMessage(this.cameraId, this.state)) }
      if (!fetched.changed) return
      this.state.lastModified = fetched.lastModified; this.state.sha256 = fetched.sha256
      const frameId = makeFrameId(fetched.capturedEpoch, fetched.data); await this.store.save(this.cameraId, frameId, fetched.data)
      const frame = { cameraId: this.cameraId, frameId, capturedAt: new Date(fetched.capturedEpoch * 1000).toISOString(), data: fetched.data }
      this.state.frameMessage = frameMessage(frame); await this.emit(this.cameraId, this.state.frameMessage)
      this.lastFrame = frame; this.pending = frame; this.wakeup?.()
    } catch (error) {
      if (signal?.aborted) return
      this.failures++; this.state.lastError = (error as Error).message
      if (this.failures >= this.config.offlineAfterFailures && this.state.online) { this.state.online = false; await this.emit(this.cameraId, statusMessage(this.cameraId, this.state)) }
    }
  }
  requeueLatest(fresh = false): boolean {
    if (fresh) this.forgetDetections?.(this.cameraId)
    if (!this.lastFrame) return false
    if (!this.pending) { this.pending = this.lastFrame; this.wakeup?.() } return true
  }
  private async pollLoop(signal: AbortSignal): Promise<void> {
    if (this.config.initialDelay) { try { await sleep(this.config.initialDelay * 1000, signal) } catch { return } }
    while (!signal.aborted) { await this.pollOnce(signal); try { await sleep(this.nextDelay() * 1000, signal) } catch { break } }
  }
  private async analysisLoop(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      if (!this.pending) await new Promise<void>((resolve) => { this.wakeup = resolve })
      this.wakeup = null; if (signal.aborted) break
      const frame = this.pending; this.pending = null; if (!frame) continue
      let result: Message
      try { result = await this.analyze(frame) } catch { result = { type: 'analysis', cameraId: frame.cameraId, frameId: frame.frameId, status: 'analysis_unavailable', viewId: null, viewConfidence: null, vehicles: [], zones: [], totalAvailable: null } }
      this.state.analysisMessage = result; await this.emit(this.cameraId, result)
    }
  }
}
