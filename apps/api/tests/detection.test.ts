import sharp from 'sharp'
import { describe, expect, it, } from 'vitest'
import { buildInput, DetectionUnavailable, DisabledDetector, FakeDetector, normaliseClass, parseGroundingDino, parseYolo, ReplicateDetector, suppressDuplicates, type Detection } from '../src/detection.js'

const jpeg = () => sharp({ create: { width: 384, height: 216, channels: 3, background: { r: 128, g: 128, b: 128 } } }).jpeg().toBuffer()
const template = '{"image":"{image}","nested":["{image}"]}'
describe('detection parsing', () => {
  it('substitutes images and normalizes labels', () => {
    expect(buildInput(template, 'URI')).toEqual({ image: 'URI', nested: ['URI'] })
    expect(normaliseClass('Truck')).toBe('truck'); expect(normaliseClass('person')).toBeNull()
  })
  it('parses Grounding DINO and YOLO with normalized boxes', () => {
    expect(parseGroundingDino({ detections: [{ bbox: [384, 216, 768, 432], label: 'car', confidence: 0.7 }] }, 768, 432)[0]?.box).toEqual([0.5, 0.5, 1, 1])
    expect(parseYolo({ json_str: JSON.stringify({ a: { x0: 0, y0: 0, x1: 384, y1: 216, score: 0.4, cls: 'van' } }) }, 768, 432)[0]?.box).toEqual([0, 0, 0.5, 0.5])
  })
  it('suppresses duplicates and group boxes', () => {
    const car: Detection = { cls: 'car', conf: 0.9, box: [0.1, 0.1, 0.3, 0.3] }
    expect(suppressDuplicates([{ ...car, conf: 0.4 }, car])).toEqual([car])
    const cars: Detection[] = [0, 1, 2].map((i) => ({ cls: 'car', conf: 0.6, box: [0.1 + i * 0.1, 0.5, 0.18 + i * 0.1, 0.6] }))
    expect(suppressDuplicates([{ cls: 'car', conf: 0.7, box: [0.08, 0.45, 0.4, 0.65] }, ...cars])).toEqual(cars)
  })
})
describe('ReplicateDetector', () => {
  it('upscales, filters and parses model output', async () => {
    let payload: Record<string, unknown> = {}
    const detector = new ReplicateDetector(async (_model, input) => { payload = input; return { detections: [{ bbox: [0, 0, 384, 216], label: 'car', confidence: 0.8 }] } }, 'owner/model:v', template, 'grounding_dino', { upscale: 2, minConfidence: 0.3 })
    expect((await detector.detect(await jpeg()))[0]?.box).toEqual([0, 0, 0.5, 0.5])
    expect(String(payload.image)).toMatch(/^data:image\/jpeg;base64,/)
    const uploaded = Buffer.from(String(payload.image).split(',')[1]!, 'base64'), metadata = await sharp(uploaded).metadata()
    expect([metadata.width, metadata.height]).toEqual([768, 432])
  })
  it('waits for short rate limits and short-circuits long ones', async () => {
    let now = 100, calls = 0
    const error = Object.assign(new Error('resets in ~9s'), { status: 429 })
    const detector = new ReplicateDetector(async () => { calls++; if (calls === 1) throw error; return { detections: [] } }, 'm', template, 'grounding_dino', { clock: () => now, sleep: async (s) => { now += s } })
    expect(await detector.detect(await jpeg())).toEqual([]); expect(now).toBe(109)
    const long = new ReplicateDetector(async () => { throw Object.assign(new Error('resets in ~45s'), { status: 429 }) }, 'm', template, 'grounding_dino', { clock: () => now })
    await expect(long.detect(await jpeg())).rejects.toThrow('rate limited')
    await expect(long.detect(await jpeg())).rejects.toThrow('rate limited')
  })
  it('bounds concurrency', async () => {
    let active = 0, peak = 0
    const detector = new ReplicateDetector(async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 20)); active--; return { detections: [] } }, 'm', template, 'grounding_dino', { maxConcurrent: 2 })
    await Promise.all(Array.from({ length: 6 }, async () => detector.detect(await jpeg())))
    expect(peak).toBe(2)
  })
  it('maps timeouts and failures to unavailable', async () => {
    const timeout = new ReplicateDetector(() => new Promise(() => {}), 'm', template, 'grounding_dino', { timeout: 0.01 })
    await expect(timeout.detect(await jpeg())).rejects.toThrow('timed out')
    const failure = new ReplicateDetector(async () => { throw new Error('boom') }, 'm', template, 'grounding_dino')
    await expect(failure.detect(await jpeg())).rejects.toThrow(DetectionUnavailable)
  })
  it('provides deterministic fake and disabled detectors', async () => {
    const fake = new FakeDetector(), image = await jpeg()
    expect(await fake.detect(image)).toEqual(await fake.detect(image))
    await expect(new DisabledDetector().detect()).rejects.toThrow('REPLICATE_API_TOKEN')
  })
})
