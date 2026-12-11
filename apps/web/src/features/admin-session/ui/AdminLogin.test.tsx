import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getAdminToken } from '@/shared/api'
import { mockApi } from '@/test/mockApi'
import { useAdminToken } from '../model/session'
import { AdminLogin } from './AdminLogin'
import { LogoutButton } from './LogoutButton'

function Gate() {
  const token = useAdminToken()
  return token ? <LogoutButton /> : <AdminLogin />
}

const status = (code: number, detail: string) => () =>
  new Response(JSON.stringify({ detail }), { status: code })

beforeEach(() => {
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

async function signInWith(token: string) {
  await userEvent.type(screen.getByLabelText('Admin token'), token)
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

test('a valid token signs in for this tab and logout forgets it', async () => {
  const calls = mockApi({ 'GET /api/admin/session': { ok: true } })
  render(<Gate />)
  await signInWith('right-token')
  expect(await screen.findByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  expect(sessionStorage.getItem('freepark:admin-token')).toBe('right-token')
  expect(calls[0].url).toBe('/api/admin/session')

  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
  expect(await screen.findByLabelText('Admin token')).toBeInTheDocument()
  expect(getAdminToken()).toBeNull()
})

test('a wrong token is refused and not kept', async () => {
  mockApi({ 'GET /api/admin/session': status(401, 'invalid token') })
  render(<Gate />)
  await signInWith('wrong')
  expect(await screen.findByRole('alert')).toHaveTextContent('That token is not valid.')
  expect(getAdminToken()).toBeNull()
})

test('rate limiting and a disabled admin area are explained', async () => {
  mockApi({ 'GET /api/admin/session': status(429, 'too many attempts') })
  const { unmount } = render(<Gate />)
  await signInWith('again')
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts')
  unmount()

  mockApi({ 'GET /api/admin/session': status(404, 'Not Found') })
  render(<Gate />)
  await signInWith('x')
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('turned off'))
})
