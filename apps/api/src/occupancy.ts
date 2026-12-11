import type { Detection } from './detection.js'
import { mergeIntervals, Polyline, type Interval } from './geometry.js'
import type { Point, Zone } from './repository.js'
import { applyHomography } from './vision/matrix.js'

const CAR_LENGTH_PER_BAND = 2.2, MIN_SAMPLES_FOR_FIT = 3, BINS = 200
const median = (values: number[]) => { const v = [...values].sort((a, b) => a - b), m = Math.floor(v.length / 2); return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2 }
export class FrameGeometry {
  constructor(readonly width: number, readonly height: number) {}
  toPx(points: Point[]): Point[] { return points.map(([x, y]) => [x * this.width, y * this.height]) }
  toNorm(points: Point[]): Point[] { return points.map(([x, y]) => [Math.round(Math.max(0, Math.min(1, x / this.width)) * 10000) / 10000, Math.round(Math.max(0, Math.min(1, y / this.height)) * 10000) / 10000]) }
}
export class ZoneShape {
  defaultLength: number | null = null
  constructor(readonly zone: Zone, readonly line: Polyline, public lengths: [number, number][]) {}
  carLength(s: number): number {
    const bandBased = CAR_LENGTH_PER_BAND * 2 * this.line.band(s)
    if (this.lengths.length && this.line.length > 0) {
      const xs = this.lengths.map((v) => v[0]), ys = this.lengths.map((v) => v[1] * this.line.length)
      let fitted: number
      if (this.lengths.length >= MIN_SAMPLES_FOR_FIT && Math.max(...xs) - Math.min(...xs) > 0.1) {
        const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length
        const denominator = xs.reduce((sum, x) => sum + (x - mx) ** 2, 0)
        const slope = xs.reduce((sum, x, i) => sum + (x - mx) * (ys[i]! - my), 0) / denominator
        fitted = my + slope * (s / this.line.length - mx)
      } else fitted = median(ys)
      return Math.max(0.15 * bandBased, Math.min(3 * bandBased, fitted))
    }
    return this.defaultLength ?? bandBased
  }
  carsBetween(a: number, b: number, steps = 24): number {
    if (b <= a) return 0
    const xs = Array.from({ length: steps + 1 }, (_, i) => a + (b - a) * i / steps)
    const values = xs.map((x) => 1 / Math.max(this.carLength(x), 1e-6))
    let sum = 0; for (let i = 0; i < steps; i++) sum += (values[i]! + values[i + 1]!) / 2 * (xs[i + 1]! - xs[i]!); return sum
  }
}
const nearFarBands = (zone: Zone): [number, number] => zone.points[0]![1] >= zone.points.at(-1)![1] ? [zone.bandNear, zone.bandFar] : [zone.bandFar, zone.bandNear]
export function mapZone(zone: Zone, homography: number[][], geometry: FrameGeometry, lengths: [number, number][]): ZoneShape {
  const points = geometry.toPx(applyHomography(homography, zone.points)), [near, far] = nearFarBands(zone)
  return new ZoneShape(zone, new Polyline(points, near * geometry.width, far * geometry.width), [...lengths])
}
type PixelBox = [number, number, number, number]
const groundPoint = (b: PixelBox): Point => [(b[0] + b[2]) / 2, b[3] - 0.05 * (b[3] - b[1])]
function occupiedInterval(line: Polyline, b: PixelBox): Interval {
  const yMid = b[1] + 0.4 * (b[3] - b[1]), corners: Point[] = [[b[0], b[3]], [b[2], b[3]], [b[0], yMid], [b[2], yMid]]
  const values = corners.map((p) => line.project(p).s); return [Math.min(...values), Math.max(...values)]
}
function footprintPoints(b: PixelBox): Point[] {
  const top = b[3] - 0.4 * (b[3] - b[1]), middle = (b[0] + b[2]) / 2
  return [[b[0], b[3]], [middle, b[3]], [b[2], b[3]], [b[0], top], [middle, top], [b[2], top]]
}
function footprintGap(line: Polyline, box: PixelBox): [number, number] | null {
  const projections = footprintPoints(box).map((p) => line.project(p)), ss = projections.map((p) => p.s)
  if (Math.max(...ss) - Math.min(...ss) <= 1e-6 && (Math.min(...ss) <= 0 || Math.max(...ss) >= line.length)) return null
  const centre = line.project(groundPoint(box)), band = line.band(centre.s); if (band <= 0) return null
  const low = Math.min(...projections.map((p) => p.signed)), high = Math.max(...projections.map((p) => p.signed)), width = Math.max(high - low, 1)
  const gap = Math.max(0, low - band, -band - high); return [gap / width, Math.abs(centre.signed) / band]
}
export interface Assignment { zoneIndex: number | null; interval: Interval | null }
export function assign(shapes: ZoneShape[], boxes: PixelBox[]): Assignment[] {
  return boxes.map((box) => {
    let best: { gap: number; offset: number; index: number } | null = null
    shapes.forEach((shape, index) => { const fit = footprintGap(shape.line, box); if (fit && fit[0] <= 0.25 && (!best || fit[0] < best.gap || (fit[0] === best.gap && fit[1] < best.offset))) best = { gap: fit[0], offset: fit[1], index } })
    return best ? { zoneIndex: (best as { index: number }).index, interval: occupiedInterval(shapes[(best as { index: number }).index]!.line, box) } : { zoneIndex: null, interval: null }
  })
}
export function spacingSamples(parked: { centre: number; interval: Interval }[], total: number): [number, number][] {
  if (total <= 0) return []
  const out: [number, number][] = []
  for (let i = 1; i < parked.length; i++) {
    const a = parked[i - 1]!, b = parked[i]!, extent = Math.min(a.interval[1] - a.interval[0], b.interval[1] - b.interval[0]), pitch = b.centre - a.centre
    if (extent > 0 && 0.15 * extent < pitch && pitch <= 1.2 * extent) out.push([(a.centre + b.centre) / 2 / total, pitch / total])
  }
  return out
}
function tighten(shape: ZoneShape, centre: number, interval: Interval): Interval {
  const half = shape.carLength(centre) / 2, a = Math.max(interval[0], centre - half), b = Math.min(interval[1], centre + half)
  return b > a ? [a, b] : interval
}
export const freeRuns = (free: boolean[]): [number, number][] => {
  const runs: [number, number][] = []; let start: number | null = null
  free.forEach((value, i) => { if (value && start === null) start = i; else if (!value && start !== null) { runs.push([start, i]); start = null } })
  if (start !== null) runs.push([start, free.length]); return runs
}
export class Smoother {
  private zones = new Map<number, { signature: string; lastSeen: number; streak: Int32Array }>()
  constructor(private readonly confirmFrames: number, private readonly maxAge = 300, private readonly clock: () => number = () => performance.now() / 1000) {}
  confirmedFree(zone: Zone, rawFree: boolean[]): boolean[] {
    const now = this.clock(), signature = JSON.stringify([zone.updatedAt, zone.points, zone.bandNear, zone.bandFar])
    let history = this.zones.get(zone.id)
    if (!history || history.signature !== signature || now - history.lastSeen > this.maxAge) { history = { signature, lastSeen: now, streak: new Int32Array(BINS) }; this.zones.set(zone.id, history) }
    history.lastSeen = now
    rawFree.forEach((free, i) => { history!.streak[i] = free ? history!.streak[i]! + 1 : 0 })
    return [...history.streak].map((v) => v >= this.confirmFrames)
  }
}
export function binsFree(length: number, occupied: Interval[]): boolean[] {
  const free = Array.from({ length: BINS }, () => true); if (length <= 0) return free
  for (const [a, b] of mergeIntervals(occupied)) { const low = Math.max(0, Math.floor(a / length * BINS)), high = Math.min(BINS, Math.ceil(b / length * BINS)); free.fill(false, low, high) }
  return free
}
export interface ZoneResult { zoneId: number; name: string; occupied: { polygon: Point[] }[]; available: { polygon: Point[]; spaces: number }[]; lengthSamples: [number, number][]; spaces: number }
export function evaluateZones(zones: Zone[], lengths: Map<number, [number, number][]>, homography: number[][], detections: Detection[], geometry: FrameGeometry, smoother: Smoother, gapMargin: number): { results: ZoneResult[]; vehicleZones: (number | null)[] } {
  const shapes = zones.map((z) => mapZone(z, homography, geometry, lengths.get(z.id) ?? []))
  const boxes = detections.map((d): PixelBox => [d.box[0] * geometry.width, d.box[1] * geometry.height, d.box[2] * geometry.width, d.box[3] * geometry.height])
  const assignments = assign(shapes, boxes)
  const vehicleZones = assignments.map((a) => a.zoneIndex === null ? null : shapes[a.zoneIndex]!.zone.id)
  const results: ZoneResult[] = []
  shapes.forEach((shape, zoneIndex) => {
    const line = shape.line, total = line.length
    const parked = assignments.map((a, i) => ({ a, i })).filter(({ a }) => a.zoneIndex === zoneIndex && a.interval).map(({ a, i }) => ({ centre: line.project(groundPoint(boxes[i]!)).s, interval: a.interval! })).sort((a, b) => a.centre - b.centre)
    const samples = spacingSamples(parked, total); shape.lengths = [...shape.lengths, ...samples]
    if (parked.length && !shape.lengths.length) shape.defaultLength = median(parked.map((p) => p.interval[1] - p.interval[0]))
    const intervals = parked.map((p) => tighten(shape, p.centre, p.interval))
    const occupied = intervals.map(([a, b]) => ({ polygon: geometry.toNorm(line.bandPolygon(a, b)) }))
    const confirmed = smoother.confirmedFree(shape.zone, binsFree(total, intervals)), available: { polygon: Point[]; spaces: number }[] = []
    for (const [start, end] of freeRuns(confirmed)) {
      const a = start / BINS * total, b = end / BINS * total, margin = shape.zone.minGapCars || gapMargin
      const spaces = Math.floor(shape.carsBetween(a, b) / margin + 1e-9)
      if (spaces >= 1) available.push({ polygon: geometry.toNorm(line.bandPolygon(a, b)), spaces })
    }
    results.push({ zoneId: shape.zone.id, name: shape.zone.name, occupied, available, lengthSamples: samples, spaces: available.reduce((sum, a) => sum + a.spaces, 0) })
  })
  return { results, vehicleZones }
}
