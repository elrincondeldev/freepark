import type { Point } from '@/shared/lib'

/** Analysed curb of one image: free stretches and stretches taken by parked cars. */
export interface OverlayZone {
  zoneId: number
  name: string
  spaces: number
  available: { polygon: Point[]; spaces: number }[]
  occupied: { polygon: Point[] }[]
}
