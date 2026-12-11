import { readFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { VisionPool } from '../src/vision/pool.js'
import { bestView, ViewMatcher } from '../src/vision/matcher.js'
import { applyHomography, identity, inverse, multiply } from '../src/vision/matrix.js'

let pool: VisionPool, matcher: ViewMatcher
beforeEach(() => { pool = new VisionPool(); matcher = new ViewMatcher(pool) })
afterEach(async () => { await pool.close() })
const frame = (name: string) => readFile(path.join(import.meta.dirname, 'fixtures', 'frames', name))
const options = { mask: [0, 0, 1, 0.09] as const, blurThreshold: 1, darkThreshold: 25 }
describe('matrix operations', () => {
  it('inverts, multiplies and applies homographies', () => {
    const h = [[2, 0, 0.1], [0, 2, 0.2], [0, 0, 1]]
    expect(multiply(h, inverse(h)).map((r) => r.map((v) => Math.round(v)))).toEqual(identity())
    expect(applyHomography(h, [[0.1, 0.1]])[0]![0]).toBeCloseTo(0.3)
  })
})
describe('OpenCV.js characterization', () => {
  it('assesses a real frame and matches the same viewpoint', async () => {
    const jpeg = await frame('04_1791962918.jpg')
    const reference = await pool.describe(jpeg, options), current = await pool.describe(jpeg, options)
    expect(reference.features.descriptorRows).toBeGreaterThan(25)
    const match = await matcher.matchPair(reference.features, current.features)
    expect(matcher.accepts(match)).toBe(true)
    expect(match!.homography[0]![0]).toBeCloseTo(1, 1)
    const view = await bestView(matcher, current.features, [{ viewId: 1, exemplarId: 2, isReference: true, brightness: 50, refHomography: identity(), features: reference.features }])
    expect(view?.viewId).toBe(1)
  })
  it('rejects too-dark frames', async () => {
    const dark = await sharp({ create: { width: 100, height: 80, channels: 3, background: { r: 0, g: 0, b: 0 } } }).jpeg().toBuffer()
    expect((await pool.describe(dark, options)).quality).toMatchObject({ ok: false, reason: 'too dark' })
  })
  it('rejects implausible transforms and survives repeated matching', async () => {
    const jpeg = await frame('04_1791962918.jpg'), description = await pool.describe(jpeg, options)
    for (let i = 0; i < 3; i++) {
      const result = await pool.match(description.features, description.features, { ...matcher.config, maxScaleChange: 1.000001 })
      expect(result).not.toBeNull()
    }
    const far = { ...description.features, keypoints: description.features.keypoints.map((v, i) => i % 2 ? v : Math.min(1, v + 0.8)) }
    expect(await matcher.matchPair(description.features, far)).toBeNull()
  })
})
