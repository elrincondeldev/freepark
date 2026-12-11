import { adminRequest, jsonBody } from '@/shared/api'
import type { View } from '../model/types'

const cam = (id: string) => encodeURIComponent(id)

/** Viewpoint administration (admin token required). */
export const viewApi = {
  list: (cameraId: string) => adminRequest<View[]>(`/api/admin/cameras/${cam(cameraId)}/views`),
  create: (cameraId: string, frameId: string, name: string) =>
    adminRequest<View>(`/api/admin/cameras/${cam(cameraId)}/views`, {
      method: 'POST',
      body: jsonBody({ frameId, name }),
    }),
  rename: (viewId: number, name: string) =>
    adminRequest<View>(`/api/admin/views/${viewId}`, { method: 'PATCH', body: jsonBody({ name }) }),
  remove: (viewId: number) =>
    adminRequest<void>(`/api/admin/views/${viewId}`, { method: 'DELETE' }),
  recaptureReference: (viewId: number, frameId: string) =>
    adminRequest<View & { zonesRealigned: boolean }>(`/api/admin/views/${viewId}/reference`, {
      method: 'POST',
      body: jsonBody({ frameId }),
    }),
}
