import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Analyzer } from '../src/analyzer.js'
import { DetectionBudget } from '../src/budget.js'
import { CandidateStore } from '../src/candidates.js'
import { loadSettings } from '../src/config.js'
import { openDatabase, type Db } from '../src/db.js'
import { DisabledDetector, FakeDetector, type Detection, type Detector } from '../src/detection.js'
import { FrameStore } from '../src/frames.js'
import type { FrameInfo } from '../src/monitor.js'
import { Repository } from '../src/repository.js'
import { ResultStore } from '../src/results.js'
import { ViewRegistry } from '../src/view-registry.js'
import { ViewMatcher } from '../src/vision/matcher.js'
import { VisionPool } from '../src/vision/pool.js'
import { statusWriter } from '../src/worker.js'

const MASK: [number, number, number, number] = [0, 0, 1, 0.09]
const fixture = (name: string) => readFile(path.join(import.meta.dirname, 'fixtures', 'frames', name))
let root: string, pool: VisionPool, db: Db, repo: Repository, results: ResultStore, store: FrameStore, matcher: ViewMatcher, views: ViewRegistry, frame: FrameInfo
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'freepark-analyzer-')); pool = new VisionPool(); db = openDatabase(); repo = new Repository(db); results = new ResultStore(db)
  store = new FrameStore(root, 5); matcher = new ViewMatcher(pool); views = new ViewRegistry(repo, store, matcher, MASK)
  frame = await frameOf('04_1791962918.jpg', 100)
})
afterEach(async () => { await pool.close(); db.close(); await rm(root, { recursive: true, force: true }) })
async function frameOf(file: string, epoch: number, cameraId = '04'): Promise<FrameInfo> { return { cameraId, frameId: `${epoch}-${String(epoch).padStart(8, '0')}`, capturedAt: new Date(epoch * 1000).toISOString(), data: await fixture(file) } }
const settings = (confirm = '1') => loadSettings({ DETECTOR: 'fake', AVAILABLE_CONFIRM_FRAMES: confirm })
class CountingDetector implements Detector { calls = 0; constructor(private readonly value: Detection[] = []) {} async detect() { this.calls++; return this.value } }
const analyzerWith = (detector: Detector, extra: { budget?: DetectionBudget; candidates?: CandidateStore } = {}, confirm = '1') => new Analyzer(settings(confirm), repo, views, detector, { results, ...extra })
const zoneOn = (viewId: number) => repo.createZone(viewId, 'Curb', [[0.1, 0.8], [0.9, 0.8]], 0.03, 0.03, null, 'Gran Vía')

describe('Analyzer pipeline gated by viewpoint', () => {
  it('reports low quality before anything else', async () => {
    frame.data = await sharp({ create: { width: 100, height: 80, channels: 3, background: { r: 0, g: 0, b: 0 } } }).jpeg().toBuffer()
    expect(await analyzerWith(new FakeDetector()).analyze(frame)).toMatchObject({ status: 'low_quality', qualityReason: 'too dark' })
  })
  it('never detects on unknown, ignored or zone-less viewpoints and leaves results untouched', async () => {
    const detector = new CountingDetector(), analyzer = analyzerWith(detector)
    expect(await analyzer.analyze(frame)).toMatchObject({ status: 'unknown_view', totalAvailable: null })
    const view = await views.createView('04', 'North', frame.data)
    expect(await analyzer.analyze(frame)).toMatchObject({ status: 'view_without_zones', viewId: view.id })
    zoneOn(view.id); repo.setIgnored(view.id, true)
    expect(await analyzer.analyze(frame)).toMatchObject({ status: 'ignored_view', viewId: view.id })
    expect(detector.calls).toBe(0); expect(results.allResults()).toEqual([])
  })
  it('stops at the hourly budget without calling the model', async () => {
    const view = await views.createView('04', 'North', frame.data); zoneOn(view.id)
    const detector = new CountingDetector(), analyzer = analyzerWith(detector, { budget: new DetectionBudget(db, 0) })
    expect(await analyzer.analyze(frame)).toMatchObject({ status: 'budget_exhausted', viewId: view.id })
    expect(detector.calls).toBe(0); expect(results.allResults()).toEqual([])
  })
  it('reports disabled detection only for configured viewpoints and refunds the budget', async () => {
    const budget = new DetectionBudget(db, 5)
    expect(await analyzerWith(new DisabledDetector(), { budget }).analyze(frame)).toMatchObject({ status: 'unknown_view' })
    const view = await views.createView('04', 'North', frame.data); zoneOn(view.id)
    expect(await analyzerWith(new DisabledDetector(), { budget }).analyze(frame)).toMatchObject({ status: 'analysis_disabled', reason: expect.stringContaining('REPLICATE_API_TOKEN') })
    expect(budget.usage().lastHour).toBe(0)
  })
  it('publishes zone results with the analysed frame ID', async () => {
    const view = await views.createView('04', 'North', frame.data), zone = zoneOn(view.id)
    expect(await analyzerWith(new FakeDetector(undefined, [])).analyze(frame)).toMatchObject({ status: 'ok', viewId: view.id, viewName: 'North', totalAvailable: 5 })
    expect(results.allResults()).toEqual([expect.objectContaining({ zoneId: zone.id, cameraId: '04', viewId: view.id, frameId: frame.frameId, spaces: 5 })])
  })
  it('reuses detections when reanalysing the same frame', async () => {
    const view = await views.createView('04', 'North', frame.data); zoneOn(view.id)
    const detector = new CountingDetector(), analyzer = analyzerWith(detector)
    await analyzer.analyze(frame); await analyzer.analyze(frame); expect(detector.calls).toBe(1)
    analyzer.forgetDetections('04'); await analyzer.analyze(frame); expect(detector.calls).toBe(2)
  })
  it('keeps zone history across viewpoint changes (A, B, A) and resets it when the zone is edited', async () => {
    const a1 = frame, b = await frameOf('34_1791962940.jpg', 101), a2 = { ...frame, frameId: '102-00000102' }, a3 = { ...frame, frameId: '103-00000103' }
    const viewA = await views.createView('04', 'North', a1.data); await views.createView('04', 'Other way', b.data)
    const zone = zoneOn(viewA.id), analyzer = analyzerWith(new CountingDetector(), {}, '2')
    expect(await analyzer.analyze(a1)).toMatchObject({ status: 'ok', totalAvailable: 0 })
    expect(await analyzer.analyze(b)).toMatchObject({ status: 'view_without_zones' })
    expect(await analyzer.analyze(a2)).toMatchObject({ status: 'ok', viewId: viewA.id, totalAvailable: 5 })
    repo.updateZone(zone.id, { points: [[0.1, 0.81], [0.9, 0.81]] })
    expect(await analyzer.analyze(a3)).toMatchObject({ status: 'ok', totalAvailable: 0 })
  })
})

describe('candidates', () => {
  it('groups sightings of one unknown viewpoint and evicts the oldest at the cap', async () => {
    const candidates = new CandidateStore(db, store, matcher, MASK, 2), detector = new CountingDetector(), analyzer = analyzerWith(detector, { candidates })
    await analyzer.analyze(await frameOf('47_1791962972.jpg', 200)); await analyzer.analyze(await frameOf('47_1791963042.jpg', 201))
    expect(candidates.list('04')).toEqual([expect.objectContaining({ sightings: 2 })])
    await analyzer.analyze(await frameOf('34_1791962940.jpg', 202))
    expect(candidates.list('04').map((c) => c.sightings)).toEqual([1, 2])
    await analyzer.analyze(frame)
    expect(candidates.list('04')).toHaveLength(2); expect(candidates.list('04').some((c) => c.sightings === 2)).toBe(false)
    expect(detector.calls).toBe(0)
  })
  it('rebuilds its feature cache from disk in a new process', async () => {
    const first = new CandidateStore(db, store, matcher, MASK, 6)
    await analyzerWith(new CountingDetector(), { candidates: first }).analyze(await frameOf('47_1791962972.jpg', 200))
    const second = new CandidateStore(db, store, matcher, MASK, 6)
    await analyzerWith(new CountingDetector(), { candidates: second }).analyze(await frameOf('47_1791963042.jpg', 201))
    expect(second.list('04')).toEqual([expect.objectContaining({ sightings: 2 })])
  })
  it('creates no candidates for an ignored viewpoint', async () => {
    const candidates = new CandidateStore(db, store, matcher, MASK, 6), view = await views.createView('04', 'Road', frame.data); repo.setIgnored(view.id, true)
    expect(await analyzerWith(new CountingDetector(), { candidates }).analyze(frame)).toMatchObject({ status: 'ignored_view' })
    expect(candidates.list('04')).toEqual([])
  })
})

describe('camera status', () => {
  it('keeps the last matched time while only unknown viewpoints are seen', async () => {
    let now = new Date('2026-01-01T10:00:00Z'); const emit = statusWriter(results, () => now)
    await emit('04', { type: 'frame', frameId: '1-aaaaaaaa', capturedAt: 'c1' })
    await emit('04', { type: 'analysis', status: 'ok', viewId: 3 })
    now = new Date('2026-01-01T10:05:00Z')
    await emit('04', { type: 'analysis', status: 'unknown_view', viewId: null })
    expect(results.camera('04')).toMatchObject({ status: 'unknown_view', viewId: null, lastMatchedAt: '2026-01-01T10:00:00.000Z', lastFrameId: '1-aaaaaaaa', online: true })
    await emit('04', { type: 'camera_status', online: false, lastError: 'timeout' })
    expect(results.camera('04')).toMatchObject({ online: false, reason: 'timeout' })
  })
})
