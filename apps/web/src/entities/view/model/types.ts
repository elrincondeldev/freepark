/** A saved camera direction, recognised automatically on each new image. */
export interface View {
  id: number
  cameraId: string
  name: string
  /** recognised but never analysed (e.g. a direction without curb parking) */
  ignored: boolean
  createdAt: string
  referenceUrl: string | null
  exemplarCount: number
  zoneCount: number
}
