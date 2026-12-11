import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { complement, mergeIntervals, Polyline } from '../src/geometry.js'
import { binsFree, evaluateZones, FrameGeometry, freeRuns, mapZone, Smoother, ZoneShape } from '../src/occupancy.js'
import { suppressDuplicates, type Box, type Detection } from '../src/detection.js'
import type { Point, Zone } from '../src/repository.js'
import { identity } from '../src/vision/matrix.js'

const geometry = new FrameGeometry(384, 216), BAND = 0.03
const zone = (id = 1, minGapCars: number | null = null): Zone => ({ id, viewId: 1, name: `Z${id}`, streetId: 'z', street: 'Z', points: [[0.1, 0.8], [0.9, 0.8]], bandNear: BAND, bandFar: BAND, minGapCars, updatedAt: 't' })
const car = (centre: number, width = 0.1): Detection => ({ cls: 'car', conf: 0.9, box: [centre - width / 2, 0.73, centre + width / 2, 0.81] })
const evaluate = (detections: Detection[], zones = [zone()], smoother = new Smoother(1)) => evaluateZones(zones, new Map(), identity(), detections, geometry, smoother, 1.15)
describe('geometry and occupancy characterization', () => {
  it('projects polylines, interpolates bands and merges intervals', () => {
    const line = new Polyline([[0, 0], [100, 0], [100, 50]], 10, 4)
    expect(line.length).toBe(150); expect(line.project([50, 3]).s).toBe(50); expect(line.project([104, 30]).distance).toBe(4)
    expect(line.band(75)).toBe(7); expect(line.bandPolygon(0, 150)).toHaveLength(6)
    expect(mergeIntervals([[5, 8], [1, 3], [2, 4]])).toEqual([[1, 4], [5, 8]])
    expect(complement([[10, 20], [15, 30]], 50)).toEqual([[0, 10], [30, 50]])
    expect(freeRuns([true, true, false, true, false, false, true])).toEqual([[0, 2], [3, 4], [6, 7]])
  })
  it('estimates empty spaces and applies minimum gap override', () => {
    expect(evaluate([]).results[0]?.spaces).toBe(5)
    expect(evaluate([], [zone(1, 3)]).results[0]?.spaces).toBe(2)
  })
  it('learns perspective-aware car length and neighbour spacing', () => {
    const z = zone(), shape = mapZone(z, identity(), geometry, []), learned = new ZoneShape(z, shape.line, [[0.2, 0.125], [0.5, 0.125], [0.8, 0.125]])
    expect(learned.carLength(150)).toBeCloseTo(0.125 * 307.2)
    const result = evaluate([car(0.45), car(0.55), car(0.8)]).results[0]!
    expect(result.lengthSamples[0]?.[0]).toBeCloseTo(0.5, 1)
    expect(result.lengthSamples[0]?.[1]).toBeCloseTo(38.4 / 307.2, 1)
  })
  it('confirms a gap only after consecutive frames and expires history', () => {
    let now = 0; const smoother = new Smoother(2, 300, () => now), z = zone(), free = binsFree(100, [])
    expect(smoother.confirmedFree(z, free).some(Boolean)).toBe(false)
    now = 70; expect(smoother.confirmedFree(z, free).every(Boolean)).toBe(true)
    now = 400; expect(smoother.confirmedFree(z, free).some(Boolean)).toBe(false)
  })
  it('marks occupied bins', () => { expect(binsFree(200, [[0, 50], [150, 200]]).filter(Boolean)).toHaveLength(100) })
})

interface Scene { zones: { id: number; name: string; points: Point[]; band_near: number; band_far: number }[]; detections: { cls: string; conf: number; box: Box }[] }
const scenes = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures', 'detections', 'real_scenes.json'), 'utf8')) as Record<string, Scene>
function runScene(name: string) {
  const scene = scenes[name]!, zones: Zone[] = scene.zones.map((z) => ({ id: z.id, viewId: 1, name: z.name, streetId: 's', street: 'S', points: z.points, bandNear: z.band_near, bandFar: z.band_far, minGapCars: null, updatedAt: 't' }))
  return evaluateZones(zones, new Map(), identity(), suppressDuplicates(scene.detections), geometry, new Smoother(1), 1.15)
}
describe('real scene fixtures', () => {
  it('keeps real parked cars in their zones', () => {
    const { vehicleZones, results } = runScene('47_1791963398.jpg')
    expect(vehicleZones.filter((id) => id !== null).length).toBeGreaterThan(3)
    expect(results.map((r) => r.name)).toEqual(['Curb 1', 'Curb 2'])
  })
  it('finds angled parking bays between groups', () => {
    const result = runScene('003_1791993112.jpg').results[0]!
    expect(result.spaces).toBeGreaterThanOrEqual(2)
    const xs = result.available[0]!.polygon.map((p) => p[0]); expect(Math.min(...xs)).toBeGreaterThan(0.6)
  })
})
