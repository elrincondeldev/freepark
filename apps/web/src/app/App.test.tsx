import { render, screen } from '@testing-library/react'
import { useStreetStore } from '@/entities/street'
import { mockApi } from '@/test/mockApi'
import { detail } from '@/test/streetDetail'
import { healthy, street } from '@/test/streets'
import { App } from './App'

class SilentSocket {
  readyState = 0
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: (() => void) | null = null
  onerror: (() => void) | null = null
  send() {}
  close() {}
}

const granVia = street('gran-via', 'Gran Vía', { status: 'free', freeSpaces: 2 })

beforeEach(() => {
  vi.unstubAllGlobals()
  vi.stubGlobal('WebSocket', SilentSocket)
  sessionStorage.clear()
  useStreetStore.setState({ streets: null, health: null, connection: 'connecting' })
  mockApi({
    'GET /api/streets/gran-via': detail(granVia),
    'GET /api/streets': { streets: [granVia], generatedAt: 'now' },
    'GET /api/health': healthy(),
    'GET https://api.github.com': { stargazers_count: 1 },
  })
})

const at = (path: string) => window.history.replaceState({}, '', path)

test('the landing page leads to the street list', () => {
  at('/')
  render(<App />)
  expect(screen.getAllByRole('link', { name: /free streets/i })[0]).toHaveAttribute('href', '/app')
})

test('the app shows the street list without any setup step', async () => {
  at('/app')
  render(<App />)
  expect(await screen.findByText('Gran Vía')).toBeInTheDocument()
  expect(screen.queryByLabelText(/token/i)).not.toBeInTheDocument()
})

test('a copied street address opens the street page directly', async () => {
  at('/app/streets/gran-via')
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'Gran Vía' })).toBeInTheDocument()
  expect(screen.getByRole('img', { name: /Towards the port/ })).toBeInTheDocument()
})

test('the admin area loads lazily and asks for the token', async () => {
  at('/admin')
  render(<App />)
  expect(await screen.findByLabelText('Admin token')).toBeInTheDocument()
})
