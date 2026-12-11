import type { AdminCamera } from '../model/types'

type Tone = 'free' | 'warn' | 'busy' | 'muted'

export const CAMERA_STATUS: Record<string, { label: string; tone: Tone }> = {
  ok: { label: 'Analysed', tone: 'free' },
  low_quality: { label: 'Poor image', tone: 'warn' },
  unknown_view: { label: 'Unknown viewpoint', tone: 'warn' },
  ignored_view: { label: 'Ignored viewpoint', tone: 'muted' },
  view_without_zones: { label: 'Viewpoint without zones', tone: 'warn' },
  budget_exhausted: { label: 'Budget exhausted', tone: 'busy' },
  analysis_disabled: { label: 'Detection off', tone: 'muted' },
  analysis_unavailable: { label: 'Detection failing', tone: 'busy' },
}

export function cameraStatus(camera: Pick<AdminCamera, 'online' | 'status'>) {
  if (camera.online === false) return { label: 'Offline', tone: 'busy' as Tone }
  if (!camera.status) return { label: 'Waiting', tone: 'muted' as Tone }
  return CAMERA_STATUS[camera.status] ?? { label: camera.status, tone: 'muted' as Tone }
}

/** A camera with zones whose images have not matched a viewpoint for this long needs a look. */
export const NOT_MATCHED_AFTER_MS = 30 * 60_000

export function notMatchedRecently(camera: AdminCamera, now: number): boolean {
  if (camera.views === 0 || camera.online === false) return false
  if (!camera.lastMatchedAt) return true
  return now - Date.parse(camera.lastMatchedAt) > NOT_MATCHED_AFTER_MS
}
