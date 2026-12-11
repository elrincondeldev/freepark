import type { MatchConfig } from './types.js'
export type Matrix3 = number[][]
export const identity = (): Matrix3 => [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
export function multiply(a: Matrix3, b: Matrix3): Matrix3 {
  return a.map((row, i) => row.map((_, j) => a[i]!.reduce((sum, v, k) => sum + v * b[k]![j]!, 0)))
}
export function inverse(m: Matrix3): Matrix3 {
  const a = m[0]![0]!, b = m[0]![1]!, c = m[0]![2]!
  const d = m[1]![0]!, e = m[1]![1]!, f = m[1]![2]!
  const g = m[2]![0]!, h = m[2]![1]!, i = m[2]![2]!
  const A = e * i - f * h, B = c * h - b * i, C = b * f - c * e
  const det = a * A + d * B + g * C
  if (Math.abs(det) < 1e-12) throw new Error('singular matrix')
  return [[A / det, B / det, C / det], [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det], [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det]]
}
export function normalizeHomography(pixel: number[], width: number, height: number): Matrix3 {
  const h: Matrix3 = [pixel.slice(0, 3), pixel.slice(3, 6), pixel.slice(6, 9)]
  const scale: Matrix3 = [[width, 0, 0], [0, height, 0], [0, 0, 1]]
  const normalized = multiply(multiply(inverse(scale), h), scale), divisor = normalized[2]![2]!
  return normalized.map((row) => row.map((v) => v / divisor))
}
export function plausibleHomography(h: Matrix3, width: number, height: number, config: MatchConfig): boolean {
  const scaleDivisor = h[2]![2]!; if (Math.abs(scaleDivisor) < 1e-12) return false
  const m = h.map((row) => row.map((v) => v / scaleDivisor))
  const a = m[0]![0]!, b = m[0]![1]!, d = m[1]![0]!, e = m[1]![1]!, det = a * e - b * d
  if (det <= 0) return false
  const scale = Math.sqrt(det), limit = config.maxScaleChange
  if (scale < 1 / limit || scale > limit) return false
  const ata00 = a * a + d * d, ata11 = b * b + e * e
  const trace = ata00 + ata11, gap = Math.sqrt(Math.max(0, trace * trace - 4 * det * det))
  const high = (trace + gap) / 2, low = (trace - gap) / 2
  if (low <= 0 || Math.sqrt(high / low) > 1.3) return false
  if (Math.abs(m[2]![0]!) * width > 0.3 || Math.abs(m[2]![1]!) * height > 0.3) return false
  return Math.abs(m[0]![2]! / width) <= config.maxTranslation && Math.abs(m[1]![2]! / height) <= config.maxTranslation
}
export function applyHomography(h: Matrix3, points: [number, number][]): [number, number][] {
  return points.map(([x, y]) => { const w = h[2]![0]! * x + h[2]![1]! * y + h[2]![2]!; return [(h[0]![0]! * x + h[0]![1]! * y + h[0]![2]!) / w, (h[1]![0]! * x + h[1]![1]! * y + h[1]![2]!) / w] })
}
