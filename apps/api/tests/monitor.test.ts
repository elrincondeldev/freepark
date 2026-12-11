import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FrameStore } from '../src/frames.js'
import { openDatabase } from '../src/db.js'
import { CameraMonitor, initialCameraState, type MonitorConfig } from '../src/monitor.js'
import { TokenBucket } from '../src/rate-limit.js'
import { Repository } from '../src/repository.js'
import { ResultStore } from '../src/results.js'
import { CityScheduler, type ScheduledMonitor } from '../src/scheduler.js'
import { FetchError, type Fetched, type SourceFetcher } from '../src/source.js'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true }))) })
async function setup(config: Partial<MonitorConfig> = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'freepark-monitor-')); roots.push(root)
  const data = Buffer.from([0xff, 0xd8, 1])
  const fetched: Fetched = { changed: true, data, lastModified: null, capturedEpoch: 100, sha256: 'abc' }
  const fetcher = { fetch: vi.fn().mockResolvedValue(fetched) } as unknown as SourceFetcher
  const emitted: unknown[] = [], monitor = new CameraMonitor('04', fetcher, new FrameStore(root, 2), async (frame) => ({ type: 'analysis', frameId: frame.frameId }), async (_id, message) => { emitted.push(message) }, initialCameraState(), { pollInterval: 1, maxBackoff: 8, offlineAfterFailures: 3, ...config })
  return { monitor, fetcher, emitted }
}
describe('CameraMonitor', () => {
  it('stores and emits frame before analysis', async () => {
    const { monitor, emitted } = await setup(); monitor.start()
    await vi.waitFor(() => { expect(emitted).toHaveLength(2) })
    expect(emitted.map((m) => (m as { type: string }).type)).toEqual(['frame', 'analysis'])
    await monitor.stop()
  })
  it('backs off and reports offline after repeated failures', async () => {
    const { monitor, fetcher, emitted } = await setup(); vi.mocked(fetcher.fetch).mockRejectedValue(new FetchError('offline'))
    await monitor.pollOnce(); await monitor.pollOnce(); await monitor.pollOnce()
    expect(monitor.nextDelay()).toBe(4); expect(emitted).toEqual([expect.objectContaining({ type: 'camera_status', online: false })])
  })
  it('requeues only when a latest frame exists', async () => {
    const { monitor } = await setup(); expect(monitor.requeueLatest()).toBe(false); await monitor.pollOnce(); expect(monitor.requeueLatest(true)).toBe(true)
  })
})
describe('rate limit and intervals', () => {
  it('caps source requests across monitors', async () => {
    let now = 0; const waits: number[] = []
    const bucket = new TokenBucket(2, () => now, async (ms) => { waits.push(ms); now += ms })
    for (let i = 0; i < 6; i++) await bucket.take()
    expect(now).toBe(2000); expect(waits.every((ms) => ms <= 500)).toBe(true)
  })
  it('switches between active and idle intervals and keeps backoff on top', async () => {
    let active = true
    const { monitor, fetcher } = await setup({ interval: () => active ? 10 : 120, maxBackoff: 60 })
    expect(monitor.nextDelay()).toBe(10); active = false; expect(monitor.nextDelay()).toBe(120)
    active = true; vi.mocked(fetcher.fetch).mockRejectedValue(new FetchError('offline'))
    for (let i = 0; i < 7; i++) await monitor.pollOnce()
    expect(monitor.nextDelay()).toBe(60)
  })
  it('waits for the limiter and the first-poll jitter before fetching', async () => {
    const take = vi.fn().mockResolvedValue(undefined)
    const { monitor, fetcher } = await setup({ limiter: { take }, initialDelay: 0.05 })
    monitor.start(); expect(fetcher.fetch).not.toHaveBeenCalled()
    await vi.waitFor(() => { expect(fetcher.fetch).toHaveBeenCalled() }); expect(take).toHaveBeenCalled()
    await monitor.stop()
  })
})

describe('CityScheduler', () => {
  function harness(listing: () => Promise<{ cameras: { id: string }[] }>) {
    const db = openDatabase(), repo = new Repository(db), results = new ResultStore(db)
    const created: { id: string; interval: () => number; delay: number; monitor: ScheduledMonitor & { stop: ReturnType<typeof vi.fn>; requeueLatest: ReturnType<typeof vi.fn> } }[] = []
    const scheduler = new CityScheduler({ listing }, repo, results, {
      activePollSeconds: 10, idlePollSeconds: 120, random: () => 0.5, configPollMs: 60_000,
      createMonitor: (id, interval, delay) => { const monitor = { start: vi.fn(), stop: vi.fn().mockResolvedValue(undefined), requeueLatest: vi.fn().mockReturnValue(true) }; created.push({ id, interval, delay, monitor }); return monitor },
    })
    return { repo, results, scheduler, created }
  }
  it('monitors catalogue cameras plus cameras with views, polling configured ones faster', async () => {
    const { repo, scheduler, created } = harness(async () => ({ cameras: [{ id: '04' }, { id: '34' }] }))
    const view = repo.createView('47', 'Avenue'); repo.createZone(view.id, 'Left', [[0, 0], [1, 1]], 0.1, 0.1, null, 'Gran Vía')
    await scheduler.start()
    expect(created.map((c) => c.id).sort()).toEqual(['04', '34', '47'])
    const avenue = created.find((c) => c.id === '47')!, other = created.find((c) => c.id === '04')!
    expect(avenue.interval()).toBe(10); expect(other.interval()).toBe(120); expect(other.delay).toBe(60)
    await scheduler.stop()
  })
  it('adds and removes monitors when the catalogue changes and keeps cameras with views when it is down', async () => {
    let cameras: { id: string }[] | null = [{ id: '04' }, { id: '34' }]
    const { repo, scheduler, created } = harness(async () => { if (!cameras) throw new Error('down'); return { cameras } })
    repo.createView('47', 'Avenue')
    await scheduler.start(); expect([...scheduler.monitors.keys()].sort()).toEqual(['04', '34', '47'])
    cameras = [{ id: '04' }, { id: '50' }]; await scheduler.refreshCatalog()
    expect([...scheduler.monitors.keys()].sort()).toEqual(['04', '47', '50']); expect(created.find((c) => c.id === '34')!.monitor.stop).toHaveBeenCalled()
    cameras = null; await scheduler.refreshCatalog()
    expect([...scheduler.monitors.keys()].sort()).toEqual(['04', '47', '50'])
    await scheduler.stop()
  })
  it('starts from cameras with views when the catalogue is down at start-up', async () => {
    const { repo, scheduler } = harness(async () => { throw new Error('down') })
    repo.createView('47', 'Avenue'); await scheduler.start()
    expect([...scheduler.monitors.keys()]).toEqual(['47']); await scheduler.stop()
  })
  it('reclassifies cameras on config changes and hands reanalysis requests to monitors', async () => {
    const { repo, results, scheduler, created } = harness(async () => ({ cameras: [{ id: '04' }] }))
    await scheduler.start(); const camera = created.find((c) => c.id === '04')!
    expect(camera.interval()).toBe(120)
    const view = repo.createView('04', 'North'); repo.createZone(view.id, 'Left', [[0, 0], [1, 1]], 0.1, 0.1); results.bumpConfig()
    results.requestReanalysis('04', true); scheduler.tick()
    expect(camera.interval()).toBe(10); expect(camera.monitor.requeueLatest).toHaveBeenCalledWith(true)
    repo.setIgnored(view.id, true); results.bumpConfig(); scheduler.tick(); expect(camera.interval()).toBe(120)
    await scheduler.stop()
  })
})
