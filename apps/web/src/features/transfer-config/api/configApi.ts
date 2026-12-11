import { adminRequest, jsonBody } from '@/shared/api'

export const configApi = {
  export: () => adminRequest<unknown>('/api/admin/export'),
  import: (snapshot: unknown) =>
    adminRequest<{ views: number; zones: number }>('/api/admin/import', {
      method: 'POST',
      body: jsonBody(snapshot),
    }),
}
