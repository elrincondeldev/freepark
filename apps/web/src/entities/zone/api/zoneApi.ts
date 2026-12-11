import { adminRequest, jsonBody } from '@/shared/api'
import type { StreetSuggestion, Zone, ZoneInput } from '../model/types'

/** Zone administration (admin token required). */
export const zoneApi = {
  list: (viewId: number) => adminRequest<Zone[]>(`/api/admin/views/${viewId}/zones`),
  create: (viewId: number, zone: ZoneInput) =>
    adminRequest<Zone>(`/api/admin/views/${viewId}/zones`, {
      method: 'POST',
      body: jsonBody(zone),
    }),
  update: (zoneId: number, patch: Partial<ZoneInput>) =>
    adminRequest<Zone>(`/api/admin/zones/${zoneId}`, { method: 'PATCH', body: jsonBody(patch) }),
  remove: (zoneId: number) =>
    adminRequest<void>(`/api/admin/zones/${zoneId}`, { method: 'DELETE' }),
  suggestStreets: async (q: string) =>
    (
      await adminRequest<{ streets: StreetSuggestion[] }>(
        `/api/admin/streets/suggest?q=${encodeURIComponent(q)}`,
      )
    ).streets,
}
