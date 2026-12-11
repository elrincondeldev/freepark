import type { Repository } from './repository.js'
import type { ResultStore } from './results.js'

export interface ScheduledMonitor { start(): void; stop(): Promise<void>; requeueLatest(fresh?: boolean): boolean }
export interface CameraSource { listing(): Promise<{ cameras: { id: string }[] }> }
export interface SchedulerOptions {
  activePollSeconds: number
  idlePollSeconds: number
  /** Creates (without starting) the monitor of one camera; `interval` gives its current base interval and `initialDelay` its start offset. */
  createMonitor(cameraId: string, interval: () => number, initialDelay: number): ScheduledMonitor
  /** Called after an admin configuration change, before cameras are reclassified. */
  onConfigChange?(): void
  catalogRefreshMs?: number
  catalogRetryMs?: number
  configPollMs?: number
  random?: () => number
}

/** Keeps one monitor per Vigo camera, polling configured cameras often and the rest rarely. */
export class CityScheduler {
  readonly monitors = new Map<string, ScheduledMonitor>()
  private active = new Set<string>()
  private catalogIds = new Set<string>()
  private configVersion = -1
  private timers: NodeJS.Timeout[] = []
  private stopped = false
  constructor(private readonly catalog: CameraSource, private readonly repo: Repository, private readonly results: ResultStore, private readonly options: SchedulerOptions) {}

  async start(): Promise<void> {
    this.tick()
    await this.refreshCatalog()
    const poll = setInterval(() => { try { this.tick() } catch { /* database busy; retry next tick */ } }, this.options.configPollMs ?? 2000)
    poll.unref(); this.timers.push(poll)
  }
  async stop(): Promise<void> {
    this.stopped = true
    for (const timer of this.timers) { clearTimeout(timer); clearInterval(timer) }
    this.timers = []
    await Promise.all([...this.monitors.values()].map((m) => m.stop())); this.monitors.clear()
  }
  isActive(cameraId: string): boolean { return this.active.has(cameraId) }

  /** Loads the official catalogue; on failure keeps monitoring cameras that have viewpoints and retries later. */
  async refreshCatalog(): Promise<boolean> {
    let ok = true
    try { this.catalogIds = new Set((await this.catalog.listing()).cameras.map((c) => c.id)) } catch { ok = false }
    if (this.stopped) return ok
    await this.reconcile(ok)
    const next = setTimeout(() => { void this.refreshCatalog() }, ok ? this.options.catalogRefreshMs ?? 6 * 3600_000 : this.options.catalogRetryMs ?? 5 * 60_000)
    next.unref(); this.timers.push(next)
    return ok
  }

  /** Applies configuration changes and pending reanalysis requests. */
  tick(): void {
    const version = this.results.configVersion()
    if (version !== this.configVersion) {
      this.configVersion = version
      this.options.onConfigChange?.()
      this.active = new Set((this.repo.db.prepare('SELECT DISTINCT v.camera_id AS id FROM views v JOIN zones z ON z.view_id = v.id WHERE v.ignored = 0').all() as { id: string }[]).map((r) => r.id))
      for (const id of this.withViews()) this.add(id)
    }
    for (const request of this.results.takeRequests()) this.monitors.get(request.cameraId)?.requeueLatest(request.fresh)
  }

  private withViews(): Set<string> { return new Set(this.repo.allViews().map((v) => v.cameraId)) }
  private async reconcile(catalogOk: boolean): Promise<void> {
    const wanted = new Set([...this.withViews(), ...(catalogOk ? this.catalogIds : [])])
    for (const id of wanted) this.add(id)
    if (!catalogOk) return
    for (const [id, monitor] of this.monitors) if (!wanted.has(id)) { this.monitors.delete(id); await monitor.stop() }
  }
  private add(cameraId: string): void {
    if (this.stopped || this.monitors.has(cameraId)) return
    const interval = () => this.active.has(cameraId) ? this.options.activePollSeconds : this.options.idlePollSeconds
    const monitor = this.options.createMonitor(cameraId, interval, (this.options.random ?? Math.random)() * interval())
    this.monitors.set(cameraId, monitor); monitor.start()
  }
}
