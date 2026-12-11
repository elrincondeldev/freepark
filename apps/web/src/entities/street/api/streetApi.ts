import { request } from '@/shared/api'
import type { Health, StreetDetail, StreetsSnapshot } from '../model/types'

export const streetApi = {
  list: () => request<StreetsSnapshot>('/api/streets'),
  get: (id: string) => request<StreetDetail>(`/api/streets/${encodeURIComponent(id)}`),
  health: () => request<Health>('/api/health'),
}
