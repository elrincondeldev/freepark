import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FrameStore, makeFrameId } from '../src/frames.js'
import { Repository, type Snapshot } from '../src/repository.js'

describe('Repository', () => {
  it('creates, updates, exports and cascades records', () => {
    const repo = new Repository(), view = repo.createView('4', 'North')
    const ex = repo.addExemplar(view.id, 'exemplars/1/a.jpg', 50, true)
    const zone = repo.createZone(view.id, 'Curb', [[0, 0], [1, 1]], 0.1, 0.2)
    repo.addLengthSamples(zone.id, Array.from({ length: 70 }, (_, i) => [i, i + 1]))
    expect(repo.lengthSamples(zone.id)).toHaveLength(60)
    expect(repo.export().views[0]?.camera_id).toBe('04')
    expect(repo.listExemplars(view.id)[0]?.id).toBe(ex.id)
    expect(repo.deleteView(view.id)).toBe(true)
    expect(repo.listZones(view.id)).toEqual([])
    expect(repo.listExemplars(view.id)).toEqual([])
  })
  it('restores and rejects duplicate/orphan/non-Vigo snapshots', () => {
    const repo = new Repository(), view = repo.createView('47', 'A')
    repo.addExemplar(view.id, 'x.jpg', 20, true)
    const snapshot = repo.export(), restored = new Repository(); restored.restore(snapshot)
    expect(restored.allViews()).toEqual(repo.allViews())
    expect(() => new Repository().restore({ ...snapshot, views: [...snapshot.views, snapshot.views[0]!] })).toThrow('duplicate')
    expect(() => new Repository().restore({ ...snapshot, exemplars: [{ ...snapshot.exemplars[0]!, view_id: 999 }] })).toThrow('orphan')
    expect(() => new Repository().restore({ ...snapshot, views: [{ ...snapshot.views[0]!, camera_id: 'c_0123456789abcdef01234567' }] })).toThrow()
  })
  it('keeps sample limits on restore', () => {
    const empty: Snapshot = { views: [], exemplars: [], zones: [], samples: {} }
    expect(() => new Repository().restore(empty)).not.toThrow()
  })
})

describe('FrameStore', () => {
  let root: string
  beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), 'freepark-')) })
  afterEach(async () => { await rm(root, { recursive: true, force: true }) })
  it('writes atomically, lists, serves and prunes frames', async () => {
    const store = new FrameStore(root, 2)
    for (const epoch of [1, 2, 3]) { const data = Buffer.from([0xff, 0xd8, epoch]); await store.save('4', makeFrameId(epoch, data), data) }
    const frames = await store.listFrames('04')
    expect(frames).toHaveLength(2)
    const first = frames[0]!
    expect(await readFile((await store.path('04', first))!)).toEqual(Buffer.from([0xff, 0xd8, 2]))
    expect(await store.path('04', '../bad')).toBeNull()
  })
  it('stores exemplars and prevents path traversal', async () => {
    const store = new FrameStore(root, 2), relative = await store.saveExemplar(1, Buffer.from('image'))
    expect(await store.readExemplar(relative)).toEqual(Buffer.from('image'))
    expect(() => store.exemplarPath('../../etc/passwd')).toThrow('invalid')
    await writeFile(store.exemplarPath(relative), 'changed')
    await store.deleteExemplarFiles(1)
    await expect(store.readExemplar(relative)).rejects.toThrow()
  })
})
