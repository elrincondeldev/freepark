import { adminRequest } from '@/shared/api'
import type { AdminCamera, ProbeResult, Usage } from '../model/types'

const cam = (id: string) => encodeURIComponent(id)

export const cameraAdminApi = {
  list: async () => (await adminRequest<{ cameras: AdminCamera[] }>('/api/admin/cameras')).cameras,
  get: (id: string) => adminRequest<AdminCamera>(`/api/admin/cameras/${cam(id)}`),
  probe: (id: string) => adminRequest<ProbeResult>(`/api/admin/cameras/${cam(id)}/probe`),
  reanalyze: (id: string) =>
    adminRequest<{ cameraId: string; queued: boolean }>(
      `/api/admin/cameras/${cam(id)}/reanalyze?fresh=true`,
      { method: 'POST' },
    ),
  usage: () => adminRequest<Usage>('/api/admin/usage'),
}
