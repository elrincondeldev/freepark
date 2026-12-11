import type { View } from '@/entities/view'
import { adminRequest, jsonBody } from '@/shared/api'

/** An unknown camera direction seen repeatedly, waiting for review. */
export interface Candidate {
  id: number
  cameraId: string
  imageUrl: string
  sightings: number
  firstSeen: string
  lastSeen: string
}

export const candidateApi = {
  list: async (cameraId: string) =>
    (
      await adminRequest<{ candidates: Candidate[] }>(
        `/api/admin/cameras/${encodeURIComponent(cameraId)}/candidates`,
      )
    ).candidates,
  promote: (id: number, name: string) =>
    adminRequest<View>(`/api/admin/candidates/${id}/promote`, {
      method: 'POST',
      body: jsonBody({ name }),
    }),
  ignore: (id: number) =>
    adminRequest<View>(`/api/admin/candidates/${id}/ignore`, { method: 'POST' }),
  remove: (id: number) => adminRequest<void>(`/api/admin/candidates/${id}`, { method: 'DELETE' }),
}
