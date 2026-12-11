import { Worker } from 'node:worker_threads'
import type { Description, DescribeOptions, Features, MatchConfig, PairMatch, RawPairMatch } from './types.js'
import { normalizeHomography, plausibleHomography } from './matrix.js'

type Job = { id: number; method: 'describe' | 'match'; payload: unknown; resolve: (value: unknown) => void; reject: (error: Error) => void }
export class VisionPool {
  private worker: Worker | undefined
  private jobs = new Map<number, Job>()
  private queue: Job[] = []
  private active: Job | undefined
  private sequence = 0
  private closing = false
  async ready(): Promise<void> {
    if (this.worker) return
    if (this.closing) throw new Error('vision pool is closed')
    const worker = new Worker(new URL('./worker.mjs', import.meta.url))
    this.worker = worker
    worker.on('message', (message: { ready?: boolean; id?: number; result?: unknown; error?: string }) => {
      if (message.ready) return
      const job = this.jobs.get(message.id!)
      if (!job) return
      this.jobs.delete(job.id); this.active = undefined
      if (message.error) job.reject(new Error(message.error)); else job.resolve(message.result)
      this.pump()
    })
    worker.on('error', (error) => {
      if (this.active) { this.active.reject(error); this.jobs.delete(this.active.id); this.active = undefined }
      this.worker = undefined
      if (!this.closing) void this.ready().then(() => this.pump()).catch(() => {})
    })
    worker.on('exit', (code) => {
      if (code && this.active) { this.active.reject(new Error(`vision worker exited with ${code}`)); this.jobs.delete(this.active.id); this.active = undefined }
    })
    await new Promise<void>((resolve, reject) => {
      const ready = (message: { ready?: boolean }) => { if (message.ready) { worker.off('message', ready); resolve() } }
      worker.on('message', ready); worker.once('error', reject)
    })
  }
  private call(method: Job['method'], payload: unknown): Promise<unknown> {
    if (this.closing) return Promise.reject(new Error('vision pool is closed'))
    return new Promise((resolve, reject) => { this.queue.push({ id: ++this.sequence, method, payload, resolve, reject }); void this.ready().then(() => this.pump()).catch(reject) })
  }
  private pump(): void {
    if (this.active || this.closing || !this.worker) return
    const job = this.queue.shift(); if (!job) return
    this.active = job; this.jobs.set(job.id, job)
    this.worker.postMessage({ id: job.id, method: job.method, payload: job.payload })
  }
  async describe(jpeg: Buffer, options: DescribeOptions): Promise<Description> { return this.call('describe', { jpeg, options }) as Promise<Description> }
  async match(exemplar: Features, frame: Features, options: MatchConfig): Promise<PairMatch | null> {
    const raw = await this.call('match', { exemplar, frame, options }) as RawPairMatch
    if (!raw.homography) return null
    const homography = normalizeHomography(raw.homography, frame.width, frame.height)
    if (!plausibleHomography(homography, frame.width, frame.height, options)) return null
    return { good: raw.good, inliers: raw.inliers, homography, inlierRatio: raw.good ? raw.inliers / raw.good : 0 }
  }
  async close(): Promise<void> {
    this.closing = true
    for (const job of [...this.queue, ...(this.active ? [this.active] : [])]) job.reject(new Error('vision pool is closed'))
    this.queue = []; this.jobs.clear(); this.active = undefined
    const worker = this.worker; this.worker = undefined
    if (worker) await worker.terminate()
  }
}
