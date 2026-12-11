import { mkdir } from 'node:fs/promises'
import { DetectionBudget } from './budget.js'
import { CandidateStore } from './candidates.js'
import { CameraCatalog } from './catalog.js'
import type { Settings } from './config.js'
import { databasePath, openDatabase, type Db } from './db.js'
import { FrameStore } from './frames.js'
import { Repository } from './repository.js'
import { ResultStore } from './results.js'
import { SourceFetcher, type FetchLike } from './source.js'
import { StreetIndex, type CameraInfo } from './streets.js'
import { ViewRegistry } from './view-registry.js'
import { ViewMatcher } from './vision/matcher.js'
import { VisionPool } from './vision/pool.js'

export interface Health {
  status: 'ok' | 'degraded'
  worker: { up: boolean; lastHeartbeat: string | null }
  cameras: { monitored: number; offline: number }
  detection: { enabled: boolean; usedLastHour: number; budgetPerHour: number }
}

/** Everything the API process needs; state shared with the worker lives in SQLite. */
export class ApiContext {
  readonly repo: Repository
  readonly results: ResultStore
  readonly store: FrameStore
  readonly fetcher: SourceFetcher
  readonly views: ViewRegistry
  readonly candidates: CandidateStore
  readonly budget: DetectionBudget
  readonly catalog: CameraCatalog
  private cameraCache = new Map<string, CameraInfo>()
  private cameraLoad: Promise<void> | null = null
  private constructor(readonly settings: Settings, readonly db: Db, private readonly pool: VisionPool, fetchClient: FetchLike, private readonly clock: () => number) {
    this.repo = new Repository(db); this.results = new ResultStore(db)
    this.store = new FrameStore(settings.dataDir, settings.frameRetention, undefined, (cameraId) => this.results.referencedFrames(cameraId))
    this.fetcher = new SourceFetcher(fetchClient, settings.fetchTimeoutSeconds)
    const matcher = new ViewMatcher(pool, { minInliers: settings.viewMinInliers })
    this.views = new ViewRegistry(this.repo, this.store, matcher, settings.viewMask, settings.viewMaxExemplars)
    this.candidates = new CandidateStore(db, this.store, matcher, settings.viewMask, settings.candidateMaxPerCamera)
    this.budget = new DetectionBudget(db, settings.maxPredictionsPerHour, clock)
    this.catalog = new CameraCatalog(fetchClient, clock)
  }
  static async create(settings: Settings, options: { fetchClient?: FetchLike; clock?: () => number; db?: Db } = {}): Promise<ApiContext> {
    await mkdir(settings.dataDir, { recursive: true })
    const pool = new VisionPool(); await pool.ready()
    return new ApiContext(settings, options.db ?? openDatabase(databasePath(settings.dataDir)), pool, options.fetchClient ?? fetch, options.clock ?? Date.now)
  }
  now(): number { return this.clock() }
  /** Tells the worker that viewpoints or zones changed. */
  configChanged(cameraId?: string): void { if (cameraId) this.views.invalidate(cameraId); else this.views.invalidateAll(); this.results.bumpConfig() }

  /** Names and positions of catalogue cameras; never fails (an unreachable catalogue gives what was loaded before). */
  async cameraInfo(): Promise<Map<string, CameraInfo>> {
    this.cameraLoad ??= this.catalog.listing().then((listing) => {
      this.cameraCache = new Map(listing.cameras.map((c) => [c.id, { name: c.name, lat: c.lat, lon: c.lon }]))
    }).catch(() => {}).finally(() => { this.cameraLoad = null })
    await this.cameraLoad
    return this.cameraCache
  }
  async streetIndex(): Promise<StreetIndex> {
    const cameras = await this.cameraInfo()
    return new StreetIndex({ streets: this.repo.streets(), zones: this.repo.allZones(), views: this.repo.allViews(), results: this.results.allResults(), cameras }, this.clock(), { freshSeconds: this.settings.resultFreshSeconds, expireSeconds: this.settings.resultExpireSeconds })
  }
  health(): Health {
    const beat = this.results.heartbeat(), up = beat.at !== null && this.clock() - beat.at <= this.settings.workerHeartbeatMaxAgeSeconds * 1000
    const offline = (this.db.prepare('SELECT COUNT(*) AS n FROM camera_status WHERE online = 0').get() as { n: number }).n
    return {
      status: up ? 'ok' : 'degraded',
      worker: { up, lastHeartbeat: beat.at === null ? null : new Date(beat.at).toISOString() },
      cameras: { monitored: up ? beat.monitored : 0, offline },
      detection: { enabled: up && beat.detectionEnabled, usedLastHour: this.budget.usage().lastHour, budgetPerHour: this.settings.maxPredictionsPerHour },
    }
  }
  async close(): Promise<void> { await this.pool.close(); this.db.close() }
}
