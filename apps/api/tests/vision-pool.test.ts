import sharp from 'sharp'
import { afterEach, describe, expect, it } from 'vitest'
import { VisionPool } from '../src/vision/pool.js'

const pools: VisionPool[] = []
afterEach(async () => { await Promise.all(pools.splice(0).map((p) => p.close())) })
const jpeg = () => sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 120, g: 130, b: 140 } } }).jpeg().toBuffer()
const options = { mask: [0, 0, 1, 0.09] as const, blurThreshold: 0, darkThreshold: 0 }
describe('VisionPool', () => {
  it('decodes grayscale in a worker and serializes concurrent jobs', async () => {
    const pool = new VisionPool(); pools.push(pool)
    const [a, b] = await Promise.all([pool.describe(await jpeg(), options), pool.describe(await jpeg(), options)])
    expect([a.width, a.height]).toEqual([64, 48]); expect(b.features.width).toBe(64)
    expect(a.quality.brightness).toBeGreaterThan(100)
  })
  it('rejects malformed images and recovers for a later job', async () => {
    const pool = new VisionPool(); pools.push(pool)
    await expect(pool.describe(Buffer.from('bad'), options)).rejects.toThrow()
    expect((await pool.describe(await jpeg(), options)).width).toBe(64)
  })
  it('rejects new and pending work on close', async () => {
    const pool = new VisionPool(); await pool.ready()
    await pool.close()
    await expect(pool.describe(await jpeg(), options)).rejects.toThrow('closed')
    await pool.close()
  })
})
