import { mkdir } from 'node:fs/promises'
import { Analyzer } from './analyzer.js'
import { DetectionBudget } from './budget.js'
import { CandidateStore } from './candidates.js'
import { CameraCatalog } from './catalog.js'
import type { Settings } from './config.js'
import { databasePath, openDatabase, type Db } from './db.js'
import { buildDetector, Semaphore } from './detection.js'
import { FrameStore } from './frames.js'
import { CameraMonitor, initialCameraState, type Message } from './monitor.js'
import { TokenBucket } from './rate-limit.js'
import { Repository } from './repository.js'
import { ResultStore } from './results.js'
import { CityScheduler } from './scheduler.js'
import { SourceFetcher, type FetchLike } from './source.js'
import { ViewRegistry } from './view-registry.js'
import { ViewMatcher } from './vision/matcher.js'
import { VisionPool } from './vision/pool.js'

export interface WorkerOptions { fetch?: FetchLike; heartbeatMs?: number; configPollMs?: number; random?: () => number; log?: (message: string) => void }
export interface WorkerRuntime { db: Db; scheduler: CityScheduler; results: ResultStore; stop(): Promise<void> }

/** Turns monitor messages into the camera status row the API reads. */
export function statusWriter(results: ResultStore, clock: () => Date = () => new Date()) {
  return async (cameraId: string, message: Message): Promise<void> => {
    if (message.type === 'frame') results.updateCamera(cameraId, { online: true, lastFrameId: String(message.frameId), lastCapturedAt: String(message.capturedAt) })
    else if (message.type === 'camera_status') results.updateCamera(cameraId, { online: Boolean(message.online), reason: message.online ? null : String(message.lastError ?? 'unreachable') })
    else if (message.type === 'analysis') {
      const viewId = typeof message.viewId === 'number' ? message.viewId : null, status = String(message.status)
      const reason = typeof message.reason === 'string' ? message.reason : typeof message.qualityReason === 'string' ? message.qualityReason : null
      results.updateCamera(cameraId, { status, reason, viewId, ...(viewId !== null && status !== 'low_quality' ? { lastMatchedAt: clock().toISOString() } : {}) })
    }
  }
}

/** The analysis process: polls every Vigo camera, analyses configured viewpoints and publishes results to SQLite. */
export async function startWorker(settings: Settings, options: WorkerOptions = {}): Promise<WorkerRuntime> {
  await mkdir(settings.dataDir, { recursive: true })
  const db = openDatabase(databasePath(settings.dataDir)), repo = new Repository(db), results = new ResultStore(db)
  const store = new FrameStore(settings.dataDir, settings.frameRetention, undefined, (cameraId) => results.referencedFrames(cameraId))
  const pool = new VisionPool(); await pool.ready()
  const matcher = new ViewMatcher(pool, { minInliers: settings.viewMinInliers })
  const views = new ViewRegistry(repo, store, matcher, settings.viewMask, settings.viewMaxExemplars)
  const budget = new DetectionBudget(db, settings.maxPredictionsPerHour)
  const candidates = new CandidateStore(db, store, matcher, settings.viewMask, settings.candidateMaxPerCamera)
  const detector = buildDetector(settings, settings.replicateApiToken ?? null, new Semaphore(settings.maxConcurrentPredictions))
  const detectionEnabled = settings.detector === 'fake' || !!settings.replicateApiToken
  const analyzer = new Analyzer(settings, repo, views, detector, { results, candidates, budget })
  const fetchClient = options.fetch ?? fetch, fetcher = new SourceFetcher(fetchClient, settings.fetchTimeoutSeconds)
  const limiter = new TokenBucket(settings.sourceMaxRequestsPerSecond), emit = statusWriter(results)
  const scheduler = new CityScheduler(new CameraCatalog(fetchClient), repo, results, {
    activePollSeconds: settings.activePollSeconds, idlePollSeconds: settings.idlePollSeconds,
    ...(options.configPollMs ? { configPollMs: options.configPollMs } : {}), ...(options.random ? { random: options.random } : {}),
    onConfigChange: () => views.invalidateAll(),
    createMonitor: (cameraId, interval, initialDelay) => new CameraMonitor(cameraId, fetcher, store, (frame) => analyzer.analyze(frame), emit, initialCameraState(),
      { pollInterval: settings.activePollSeconds, maxBackoff: settings.maxBackoffSeconds, offlineAfterFailures: settings.offlineAfterFailures, interval, limiter, initialDelay }, analyzer.forgetDetections),
  })
  const beat = () => { try { results.writeHeartbeat({ monitored: scheduler.monitors.size, detectionEnabled, budgetPerHour: settings.maxPredictionsPerHour }) } catch (error) { options.log?.(`heartbeat failed: ${(error as Error).message}`) } }
  beat()
  await scheduler.start()
  beat()
  const heartbeat = setInterval(beat, options.heartbeatMs ?? 5000)
  options.log?.(`worker monitoring ${scheduler.monitors.size} cameras; detection ${detectionEnabled ? 'enabled' : 'disabled'}`)
  let stopped = false
  return {
    db, scheduler, results,
    stop: async () => {
      if (stopped) return; stopped = true
      clearInterval(heartbeat); await scheduler.stop(); await pool.close(); db.close()
    },
  }
}
