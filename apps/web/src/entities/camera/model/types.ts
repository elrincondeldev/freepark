export type CameraStatus =
  | 'ok'
  | 'low_quality'
  | 'unknown_view'
  | 'ignored_view'
  | 'view_without_zones'
  | 'budget_exhausted'
  | 'analysis_disabled'
  | 'analysis_unavailable'

/** A monitored camera as the admin area sees it. */
export interface AdminCamera {
  id: string
  name: string
  lat: number | null
  lon: number | null
  online: boolean | null
  status: CameraStatus | string | null
  reason: string | null
  viewId: number | null
  lastFrameId: string | null
  lastFrameUrl: string | null
  lastCapturedAt: string | null
  lastMatchedAt: string | null
  views: number
  zones: number
  candidates: number
}

export interface ProbeResult {
  cameraId: string
  frameId: string
  capturedAt: string
  url: string
}

export interface Usage {
  lastHour: number
  last24h: number
  budgetPerHour: number
  perCamera: { cameraId: string; count: number }[]
}
