import { mockApi } from '@/test/mockApi'
import { adminRequest, getAdminToken, setAdminToken } from './adminAuth'

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
})

test('keeps the token in sessionStorage only and sends it as a bearer token', async () => {
  setAdminToken('s3cret')
  expect(sessionStorage.getItem('freepark:admin-token')).toBe('s3cret')
  expect(JSON.stringify({ ...localStorage })).not.toContain('s3cret')
  const fetchSpy = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
  vi.stubGlobal('fetch', fetchSpy)
  await adminRequest('/api/admin/session')
  const init = (fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1]
  expect((init.headers as Record<string, string>).Authorization).toBe('Bearer s3cret')
})

test('a 401 signs the tab out', async () => {
  setAdminToken('old')
  mockApi({
    'GET /api/admin/cameras': () =>
      new Response(JSON.stringify({ detail: 'invalid token' }), { status: 401 }),
  })
  await expect(adminRequest('/api/admin/cameras')).rejects.toMatchObject({ status: 401 })
  expect(getAdminToken()).toBeNull()
})
