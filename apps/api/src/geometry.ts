import type { Point } from './repository.js'
export type Interval = [number, number]
export interface Projection { s: number; distance: number; signed: number }
export class Polyline {
  readonly points: Point[]
  readonly segmentLengths: number[]
  readonly cumulative: number[]
  readonly length: number
  constructor(points: Point[], readonly bandNear: number, readonly bandFar: number) {
    if (points.length < 2) throw new Error('a polyline needs at least two points')
    this.points = points
    this.segmentLengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i]![0], p[1] - points[i]![1]))
    this.cumulative = [0]; this.segmentLengths.forEach((v) => this.cumulative.push(this.cumulative.at(-1)! + v)); this.length = this.cumulative.at(-1)!
  }
  band(s: number): number { const t = this.length ? Math.max(0, Math.min(1, s / this.length)) : 0; return this.bandNear + (this.bandFar - this.bandNear) * t }
  project(p: Point): Projection {
    let best: Projection = { s: 0, distance: Infinity, signed: 0 }
    for (let i = 0; i < this.segmentLengths.length; i++) {
      const length = this.segmentLengths[i]!, a = this.points[i]!, b = this.points[i + 1]!; if (!length) continue
      const dx = (b[0] - a[0]) / length, dy = (b[1] - a[1]) / length
      const t = Math.max(0, Math.min(length, (p[0] - a[0]) * dx + (p[1] - a[1]) * dy))
      const ox = p[0] - (a[0] + dx * t), oy = p[1] - (a[1] + dy * t), distance = Math.hypot(ox, oy)
      if (distance < best.distance) best = { s: this.cumulative[i]! + t, distance, signed: (dx * oy - dy * ox >= 0 ? 1 : -1) * distance }
    }
    return best
  }
  private segment(s: number): number {
    let index = this.cumulative.findIndex((v) => v > s)
    if (index < 0) index = this.cumulative.length - 1
    return Math.max(0, Math.min(index - 1, this.segmentLengths.length - 1))
  }
  pointAt(value: number): Point {
    const s = Math.max(0, Math.min(this.length, value)), i = this.segment(s), length = this.segmentLengths[i]!, a = this.points[i]!, b = this.points[i + 1]!
    if (!length) return [...a]
    const t = (s - this.cumulative[i]!) / length; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  }
  normalAt(value: number): Point {
    const s = Math.max(0, Math.min(this.length, value)), i = this.segment(s), a = this.points[i]!, b = this.points[i + 1]!
    const norm = Math.hypot(b[0] - a[0], b[1] - a[1]); return norm ? [-(b[1] - a[1]) / norm, (b[0] - a[0]) / norm] : [0, 0]
  }
  bandPolygon(s0: number, s1: number): Point[] {
    const samples = [s0, ...this.cumulative.slice(1, -1).filter((s) => s > s0 && s < s1), s1]
    const left = samples.map((s): Point => { const p = this.pointAt(s), n = this.normalAt(s), b = this.band(s); return [p[0] + n[0] * b, p[1] + n[1] * b] })
    const right = samples.map((s): Point => { const p = this.pointAt(s), n = this.normalAt(s), b = this.band(s); return [p[0] - n[0] * b, p[1] - n[1] * b] })
    return [...left, ...right.reverse()]
  }
}
export function mergeIntervals(intervals: Interval[]): Interval[] {
  const merged: Interval[] = []
  for (const [a, b] of [...intervals].sort((x, y) => x[0] - y[0])) { const last = merged.at(-1); if (last && a <= last[1]) last[1] = Math.max(last[1], b); else merged.push([a, b]) }
  return merged
}
export function complement(intervals: Interval[], total: number): Interval[] {
  const gaps: Interval[] = []; let cursor = 0
  for (let [a, b] of mergeIntervals(intervals)) { a = Math.max(0, a); b = Math.min(total, b); if (a > cursor) gaps.push([cursor, a]); cursor = Math.max(cursor, b) }
  if (cursor < total) gaps.push([cursor, total]); return gaps
}
