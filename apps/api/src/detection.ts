import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import Replicate from 'replicate'
import type { ReplicateOutputFormat, Settings } from './config.js'

export type Box = [number, number, number, number]
export interface Detection { cls: string; conf: number; box: Box }
export interface Detector { detect(jpeg: Buffer): Promise<Detection[]> }
export class DetectionDisabled extends Error {}
export class DetectionUnavailable extends Error {}
export type Runner = (model: string, payload: Record<string, unknown>) => Promise<unknown>
const VEHICLE_CLASSES = new Set(['car', 'van', 'truck', 'bus', 'motorcycle'])
export function normaliseClass(label: string): string | null {
  for (const token of label.toLowerCase().replaceAll(',', ' ').split(/\s+/)) if (VEHICLE_CLASSES.has(token)) return token
  return null
}
const clip = (v: number) => Math.max(0, Math.min(1, v))
function clipBox(x1: number, y1: number, x2: number, y2: number, w: number, h: number): Box | null {
  const box: Box = [clip(x1 / w), clip(y1 / h), clip(x2 / w), clip(y2 / h)]
  return box[2] > box[0] && box[3] > box[1] ? box : null
}
export function buildInput(template: string, imageUri: string): Record<string, unknown> {
  const substitute = (value: unknown): unknown => value === '{image}' ? imageUri : Array.isArray(value) ? value.map(substitute) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substitute(v)])) : value
  const result = substitute(JSON.parse(template))
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('model input must be an object')
  return result as Record<string, unknown>
}
export function parseGroundingDino(output: unknown, w: number, h: number): Detection[] {
  const detections = (output as { detections?: unknown[] } | null)?.detections ?? []
  if (!Array.isArray(detections)) throw new TypeError('detections must be an array')
  const out: Detection[] = []
  for (const raw of detections) {
    const det = raw as Record<string, unknown>, bbox = det.bbox as number[]
    const cls = normaliseClass(String(det.label ?? '')), box = Array.isArray(bbox) && bbox.length === 4 ? clipBox(Number(bbox[0]), Number(bbox[1]), Number(bbox[2]), Number(bbox[3]), w, h) : null
    if (cls && box) out.push({ cls, conf: Number(det.confidence ?? 0), box })
  }
  return out
}
export function parseYolo(output: unknown, w: number, h: number): Detection[] {
  const wrapped = output && typeof output === 'object' && !Array.isArray(output) ? (output as Record<string, unknown>).json_str ?? output : output
  const data = typeof wrapped === 'string' ? JSON.parse(wrapped) : wrapped
  const items = data && typeof data === 'object' && !Array.isArray(data) ? Object.values(data) : data ?? []
  if (!Array.isArray(items)) throw new TypeError('invalid YOLO output')
  const out: Detection[] = []
  for (const raw of items) {
    const det = raw as Record<string, unknown>, cls = normaliseClass(String(det.cls ?? det.label ?? ''))
    const box = clipBox(Number(det.x0), Number(det.y0), Number(det.x1), Number(det.y1), w, h)
    if (cls && box) out.push({ cls, conf: Number(det.score ?? 0), box })
  }
  return out
}
const area = (b: Box) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1])
function iou(a: Box, b: Box): number {
  const intersection = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
  const union = area(a) + area(b) - intersection; return union > 0 ? intersection / union : 0
}
const containsCentre = (outer: Box, inner: Box) => outer[0] <= (inner[0] + inner[2]) / 2 && (inner[0] + inner[2]) / 2 <= outer[2] && outer[1] <= (inner[1] + inner[3]) / 2 && (inner[1] + inner[3]) / 2 <= outer[3]
export function suppressDuplicates(detections: Detection[], threshold = 0.5): Detection[] {
  const kept: Detection[] = []
  for (const det of [...detections].sort((a, b) => b.conf - a.conf)) if (kept.every((other) => iou(det.box, other.box) <= threshold)) kept.push(det)
  return kept.filter((det) => kept.filter((other) => other !== det && containsCentre(det.box, other.box) && area(det.box) > 1.8 * area(other.box)).length < 2)
}
export class Semaphore {
  private available: number
  private queue: (() => void)[] = []
  constructor(count: number) { this.available = count }
  async use<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.available) await new Promise<void>((resolve) => this.queue.push(resolve)); else this.available--
    try { return await fn() } finally { const next = this.queue.shift(); if (next) next(); else this.available++ }
  }
}
export function replicateRunner(token: string): Runner {
  const client = new Replicate({ auth: token })
  return async (model, payload) => client.run(model as `${string}/${string}:${string}`, { input: payload })
}
interface DetectorOptions {
  upscale?: number; minConfidence?: number; maxBoxArea?: number; timeout?: number; semaphore?: Semaphore; maxConcurrent?: number; maxRateLimitWait?: number; clock?: () => number; sleep?: (seconds: number) => Promise<void>
}
const defaultSleep = (seconds: number) => new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000))
export class ReplicateDetector implements Detector {
  predictions = 0
  private blockedUntil = 0
  private readonly semaphore: Semaphore
  private readonly options: Required<Omit<DetectorOptions, 'semaphore'>>
  constructor(private readonly runner: Runner, private readonly model: string, private readonly template: string, private readonly format: ReplicateOutputFormat, options: DetectorOptions = {}) {
    this.semaphore = options.semaphore ?? new Semaphore(options.maxConcurrent ?? 4)
    this.options = { upscale: options.upscale ?? 2, minConfidence: options.minConfidence ?? 0.3, maxBoxArea: options.maxBoxArea ?? 1, timeout: options.timeout ?? 90, maxConcurrent: options.maxConcurrent ?? 4, maxRateLimitWait: options.maxRateLimitWait ?? 20, clock: options.clock ?? (() => performance.now() / 1000), sleep: options.sleep ?? defaultSleep }
  }
  async detect(jpeg: Buffer): Promise<Detection[]> {
    if (this.blockedUntil - this.options.clock() > this.options.maxRateLimitWait) throw new DetectionUnavailable('rate limited')
    let image = sharp(jpeg, { limitInputPixels: 4096 * 4096 })
    const metadata = await image.metadata()
    if (!metadata.width || !metadata.height) throw new DetectionUnavailable('frame could not be decoded')
    if (this.options.upscale !== 1) image = image.resize(Math.round(metadata.width * this.options.upscale), Math.round(metadata.height * this.options.upscale), { kernel: sharp.kernel.lanczos3 })
    const data = await image.jpeg({ quality: 92 }).toBuffer()
    const width = Math.round(metadata.width * this.options.upscale), height = Math.round(metadata.height * this.options.upscale)
    const payload = buildInput(this.template, `data:image/jpeg;base64,${data.toString('base64')}`)
    const output = await this.semaphore.use(() => this.predict(payload))
    try {
      const detections = this.format === 'grounding_dino' ? parseGroundingDino(output, width, height) : parseYolo(output, width, height)
      return suppressDuplicates(detections.filter((d) => d.conf >= this.options.minConfidence && area(d.box) <= this.options.maxBoxArea))
    } catch (error) { throw new DetectionUnavailable(`unexpected model output: ${(error as Error).message}`) }
  }
  private async predict(payload: Record<string, unknown>): Promise<unknown> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const wait = this.blockedUntil - this.options.clock()
      if (wait > this.options.maxRateLimitWait) throw new DetectionUnavailable(`rate limited for ${wait.toFixed(0)}s`)
      if (wait > 0) await this.options.sleep(wait)
      this.predictions++
      let timer: NodeJS.Timeout | undefined
      try {
        return await Promise.race([this.runner(this.model, payload), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new DetectionUnavailable('prediction timed out')), this.options.timeout * 1000) })])
      } catch (raw) {
        const error = raw as Error & { status?: number; detail?: string }
        if (error instanceof DetectionUnavailable) throw error
        if (error.status !== 429) throw new DetectionUnavailable([401, 403].includes(error.status ?? 0) ? 'Replicate rejected this API key' : 'prediction failed')
        const retry = Number(error.detail?.match(/resets in ~?(\d+(?:\.\d+)?)s/)?.[1] ?? error.message.match(/resets in ~?(\d+(?:\.\d+)?)s/)?.[1] ?? 10)
        this.blockedUntil = this.options.clock() + retry
        if (attempt === 2 || retry > this.options.maxRateLimitWait) throw new DetectionUnavailable(`rate limited for ${retry.toFixed(0)}s`)
      } finally { if (timer) clearTimeout(timer) }
    }
    throw new DetectionUnavailable('rate limited')
  }
}
export class DisabledDetector implements Detector { async detect(): Promise<Detection[]> { throw new DetectionDisabled('Analysis is disabled: REPLICATE_API_TOKEN is not set on the server') } }
export class FakeDetector implements Detector {
  calls = 0
  private table: Record<string, Detection[]>
  constructor(fixture?: string, private readonly slots: Box[] = [[0.30, 0.55, 0.38, 0.68], [0.24, 0.66, 0.33, 0.80], [0.17, 0.78, 0.29, 0.95], [0.60, 0.50, 0.68, 0.62], [0.66, 0.60, 0.76, 0.75], [0.74, 0.72, 0.88, 0.92]]) {
    this.table = fixture ? JSON.parse(readFileSync(fixture, 'utf8')) as Record<string, Detection[]> : {}
  }
  async detect(jpeg: Buffer): Promise<Detection[]> {
    this.calls++; const digest = createHash('sha256').update(jpeg).digest('hex')
    if (Object.keys(this.table).length) { const key = Object.keys(this.table).find((k) => k !== '*' && digest.startsWith(k)) ?? '*'; return [...(this.table[key] ?? [])] }
    let seed = Number.parseInt(digest.slice(0, 8), 16)
    const random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
    return this.slots.filter(() => random() < 0.7).map((box) => ({ cls: 'car', conf: 0.9, box }))
  }
}
export function buildDetector(settings: Settings, token: string | null = null, semaphore?: Semaphore): Detector {
  if (settings.detector === 'fake') return new FakeDetector(settings.fakeDetectionsFile)
  if (!token) return new DisabledDetector()
  return new ReplicateDetector(replicateRunner(token), settings.replicateModel, settings.replicateInputTemplate, settings.replicateOutputFormat, { upscale: settings.detectionUpscale, minConfidence: settings.detectionMinConfidence, maxBoxArea: settings.detectionMaxBoxArea, timeout: settings.replicateTimeoutSeconds, ...(semaphore ? { semaphore } : { maxConcurrent: settings.maxConcurrentPredictions }) })
}
