import { act, render, screen, waitFor } from '@testing-library/react'
import { useFollowedStore, useStreetStore } from '@/entities/street'
import { mockApi } from '@/test/mockApi'
import { detail } from '@/test/streetDetail'
import { street } from '@/test/streets'
import { StreetPage } from './StreetPage'

const granVia = street('gran-via', 'Gran Vía', { status: 'free', freeSpaces: 1 })

beforeEach(() => {
  vi.unstubAllGlobals()
  useStreetStore.setState({ streets: null, connection: 'open' })
  useFollowedStore.setState({ ids: [], explained: true })
})

test('shows the analysed image with green free and red occupied stretches', async () => {
  mockApi({ 'GET /api/streets/gran-via': detail(granVia) })
  render(<StreetPage id="gran-via" />)
  expect(await screen.findByRole('heading', { name: 'Gran Vía' })).toBeInTheDocument()
  const img = screen.getByRole('img', { name: 'Gran Vía / Urzaiz, Towards the port' })
  expect(img).toHaveAttribute('src', '/api/cameras/47/frames/f-123.jpg')
  expect(document.querySelectorAll('[data-kind="available"]')).toHaveLength(1)
  expect(document.querySelectorAll('[data-kind="occupied"]')).toHaveLength(1)
  expect(screen.getByText('Captured 2 min ago')).toBeInTheDocument()
  expect(screen.getByText('Right curb: 1 free')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /All streets/ })).toHaveAttribute('href', '/app')
  expect(screen.getByRole('button', { name: 'Follow Gran Vía' })).toBeInTheDocument()
})

test('a stale entry is marked outdated', async () => {
  const d = detail(granVia)
  d.entries[0].freshness = 'stale'
  mockApi({ 'GET /api/streets/gran-via': d })
  render(<StreetPage id="gran-via" />)
  expect(await screen.findByText('Outdated')).toBeInTheDocument()
})

test('reloads when the live summary changes', async () => {
  const calls = mockApi({ 'GET /api/streets/gran-via': detail(granVia) })
  render(<StreetPage id="gran-via" />)
  await screen.findByRole('heading', { name: 'Gran Vía' })
  act(() =>
    useStreetStore.getState().apply({
      type: 'street',
      street: { ...granVia, freeSpaces: 2, updatedAt: new Date().toISOString() },
    }),
  )
  await waitFor(() =>
    expect(calls.filter((c) => c.url === '/api/streets/gran-via')).toHaveLength(2),
  )
})

test('a street that no longer exists shows not found with a way back', async () => {
  mockApi({})
  render(<StreetPage id="gone" />)
  expect(await screen.findByRole('heading', { name: 'Street not found' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to all streets' })).toHaveAttribute('href', '/app')
})
