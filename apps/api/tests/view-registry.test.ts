import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FrameStore } from '../src/frames.js'
import { Repository } from '../src/repository.js'
import { ViewRegistry } from '../src/view-registry.js'
import { ViewMatcher } from '../src/vision/matcher.js'
import { VisionPool } from '../src/vision/pool.js'

let root: string, pool: VisionPool
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), 'freepark-views-')); pool = new VisionPool() })
afterEach(async () => { await pool.close(); await rm(root, { recursive: true, force: true }) })
const jpeg = () => readFile(path.join(import.meta.dirname, 'fixtures', 'frames', '04_1791962918.jpg'))
describe('ViewRegistry', () => {
  it('returns unknown for a camera without exemplars', async () => {
    const registry = new ViewRegistry(new Repository(), new FrameStore(root, 2), new ViewMatcher(pool), [0, 0, 1, 0.09])
    const description = await new ViewMatcher(pool).describe(await jpeg(), [0, 0, 1, 0.09])
    expect(await registry.match('04', description)).toBeNull()
  })
  it('creates, matches, learns, realigns and deletes views', async () => {
    const repo = new Repository(), store = new FrameStore(root, 5), matcher = new ViewMatcher(pool)
    const registry = new ViewRegistry(repo, store, matcher, [0, 0, 1, 0.09])
    const image = await jpeg(), view = await registry.createView('04', 'North', image)
    repo.createZone(view.id, 'Curb', [[0.1, 0.1], [0.2, 0.2]], 0.05, 0.05)
    const description = await matcher.describe(image, [0, 0, 1, 0.09])
    const match = await registry.match('04', description)
    expect(match).toMatchObject({ viewId: view.id, confidence: 1 })
    expect(await registry.maybeLearnExemplar('04', match!, image, { ...description, quality: { ...description.quality, brightness: description.quality.brightness + 30 } })).toBe(true)
    expect(repo.listExemplars(view.id)).toHaveLength(2)
    expect(await registry.recaptureReference(view, image)).toBe(true)
    expect(repo.listExemplars(view.id)).toHaveLength(1)
    expect(repo.listZones(view.id)[0]?.points[0]?.[0]).toBeCloseTo(0.1, 1)
    expect(await readFile((await registry.referencePath(view.id))!)).toEqual(image)
    await registry.deleteView(view)
    expect(repo.allViews()).toEqual([])
  })
})
