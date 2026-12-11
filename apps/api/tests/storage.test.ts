import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DetectionBudget } from '../src/budget.js'
import { getMeta, openDatabase, SCHEMA_VERSION } from '../src/db.js'
import { FrameStore, makeFrameId } from '../src/frames.js'
import { Repository, streetSlug } from '../src/repository.js'
import { ResultStore } from '../src/results.js'

let root: string
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), 'freepark-storage-')) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

describe('database', () => {
  it('opens one file from two connections and migrates idempotently', () => {
    const file = path.join(root, 'db', 'freepark.db'), a = openDatabase(file), b = openDatabase(file)
    expect(getMeta(a, 'schema_version')).toBe(String(SCHEMA_VERSION))
    new Repository(a).createView('4', 'North')
    expect(new Repository(b).allViews()).toHaveLength(1)
    a.close(); b.close()
    const again = openDatabase(file); expect(getMeta(again, 'schema_version')).toBe(String(SCHEMA_VERSION)); again.close()
  })
})

describe('streets in the repository', () => {
  it('derives stable slugs and shares a street across case and accents', () => {
    expect(streetSlug(' Gran Vía ')).toBe('gran-via')
    const repo = new Repository(), view = repo.createView('47', 'Avenue')
    const a = repo.createZone(view.id, 'Left', [[0, 0], [1, 1]], 0.1, 0.1, null, 'Gran Vía')
    const b = repo.createZone(view.id, 'Right', [[0, 0], [1, 1]], 0.1, 0.1, null, 'gran via')
    expect(a.streetId).toBe('gran-via'); expect(b.street).toBe('Gran Vía'); expect(repo.streets()).toEqual([{ id: 'gran-via', name: 'Gran Vía' }])
    expect(repo.suggestStreets('gran')).toEqual([{ id: 'gran-via', name: 'Gran Vía' }])
    expect(() => repo.createZone(view.id, 'Bad', [[0, 0], [1, 1]], 0.1, 0.1, null, '  !! ')).toThrow('street')
  })
  it('moves zones between streets and removes streets without zones', () => {
    const repo = new Repository(), view = repo.createView('47', 'Avenue')
    const zone = repo.createZone(view.id, 'Left', [[0, 0], [1, 1]], 0.1, 0.1, null, 'Urzaiz')
    repo.updateZone(zone.id, { street: 'Colón' }); expect(repo.streets().map((s) => s.name)).toEqual(['Colón'])
    repo.deleteView(view.id); expect(repo.streets()).toEqual([]); expect(repo.allZones()).toEqual([])
  })
  it('round-trips streets and ignored views through export/restore and defaults missing streets to zone names', () => {
    const repo = new Repository(), view = repo.createView('47', 'Avenue'), ignored = repo.createView('47', 'Road', true)
    repo.createZone(view.id, 'Left', [[0, 0], [1, 1]], 0.1, 0.1, null, 'Gran Vía')
    const snapshot = repo.export(), restored = new Repository(); restored.restore(snapshot)
    expect(restored.getView(ignored.id)?.ignored).toBe(true); expect(restored.allZones()[0]?.street).toBe('Gran Vía')
    const legacy = new Repository(); legacy.restore({ ...snapshot, zones: snapshot.zones.map((z) => { const copy: Partial<typeof z> = { ...z }; delete copy.street; return copy as typeof z }) })
    expect(legacy.allZones()[0]?.street).toBe('Left')
  })
  it('keeps the old configuration when a restore is invalid', () => {
    const repo = new Repository(), view = repo.createView('47', 'Avenue'); repo.createZone(view.id, 'Left', [[0, 0], [1, 1]], 0.1, 0.1)
    const bad = { ...repo.export(), zones: [{ ...repo.export().zones[0]!, view_id: 999 }] }
    expect(() => repo.restore(bad)).toThrow('orphan'); expect(repo.allZones()).toHaveLength(1)
  })
})

describe('results', () => {
  it('increments seq on every write, survives reopening and ignores deleted zones', () => {
    const file = path.join(root, 'r.db'), db = openDatabase(file), repo = new Repository(db), results = new ResultStore(db)
    const view = repo.createView('47', 'Avenue'), zone = repo.createZone(view.id, 'Left', [[0, 0], [1, 1]], 0.1, 0.1)
    const frame = { cameraId: '47', viewId: view.id, frameId: '1-aaaaaaaa', capturedAt: new Date().toISOString() }
    results.writeZoneResults(frame, [{ zoneId: zone.id, spaces: 1, available: [{ polygon: [[0, 0], [1, 1]], spaces: 1 }], occupied: [] }])
    const first = results.seq()
    results.writeZoneResults({ ...frame, frameId: '2-bbbbbbbb' }, [{ zoneId: zone.id, spaces: 0, available: [], occupied: [] }, { zoneId: 999, spaces: 3, available: [], occupied: [] }])
    expect(results.seq()).toBeGreaterThan(first); expect(results.referencedFrames('47')).toEqual(new Set(['2-bbbbbbbb']))
    db.close()
    const reopened = new ResultStore(openDatabase(file)); expect(reopened.allResults()).toEqual([expect.objectContaining({ zoneId: zone.id, spaces: 0, frameId: '2-bbbbbbbb' })])
    reopened.db.close()
  })
  it('merges camera status patches and hands out reanalysis requests once', () => {
    const results = new ResultStore(openDatabase())
    results.updateCamera('47', { lastFrameId: '1-aaaaaaaa', lastCapturedAt: 'x' }); results.updateCamera('47', { status: 'ok', viewId: 3, lastMatchedAt: 'y' }); results.updateCamera('47', { status: 'unknown_view', viewId: null })
    expect(results.camera('47')).toMatchObject({ status: 'unknown_view', viewId: null, lastFrameId: '1-aaaaaaaa', lastMatchedAt: 'y' })
    results.requestReanalysis('47', true); expect(results.takeRequests()).toEqual([expect.objectContaining({ cameraId: '47', fresh: true })]); expect(results.takeRequests()).toEqual([])
    expect(results.configVersion()).toBe(0); results.bumpConfig(); expect(results.configVersion()).toBe(1)
  })
})

describe('detection budget', () => {
  it('caps detections per rolling hour and reports usage', () => {
    let now = 1_000_000_000; const budget = new DetectionBudget(openDatabase(), 2, () => now)
    expect(budget.tryAcquire('47')).toBe(true); expect(budget.tryAcquire('04')).toBe(true); expect(budget.tryAcquire('47')).toBe(false)
    expect(budget.usage()).toMatchObject({ lastHour: 2, last24h: 2, budgetPerHour: 2, perCamera: [{ cameraId: '04', count: 1 }, { cameraId: '47', count: 1 }] })
    budget.refund('04'); expect(budget.usage().lastHour).toBe(1)
    now += 3_600_001; expect(budget.tryAcquire('47')).toBe(true); expect(budget.usage()).toMatchObject({ lastHour: 1, last24h: 2 })
  })
})

describe('frame protection', () => {
  it('keeps frames referenced by published results when pruning', async () => {
    const keep = new Set<string>(), store = new FrameStore(root, 2, undefined, () => keep)
    const ids: string[] = []
    for (const epoch of [1, 2, 3, 4]) { const data = Buffer.from([0xff, 0xd8, epoch]), id = makeFrameId(epoch, data); ids.push(id); if (epoch === 1) keep.add(id); await store.save('47', id, data) }
    expect(await store.listFrames('47')).toEqual([ids[0], ids[3]])
    const relative = await store.saveCandidate(5, Buffer.from('jpeg')); expect(await store.readExemplar(relative)).toEqual(Buffer.from('jpeg'))
    await store.deleteCandidateFile(relative); await expect(store.readExemplar(relative)).rejects.toThrow()
  })
})
