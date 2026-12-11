import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { View } from '@/entities/view'
import type { Zone } from '@/entities/zone'
import { useToastStore } from '@/shared/ui'
import { mockApi } from '@/test/mockApi'

import { ZoneEditor } from './ZoneEditor'

const view: View = {
  id: 3,
  cameraId: '47',
  name: 'Avenue',
  ignored: false,
  createdAt: '',
  referenceUrl: '/api/views/3/reference.jpg',
  exemplarCount: 1,
  zoneCount: 1,
}

const zone: Zone = {
  id: 11,
  viewId: 3,
  name: 'Right curb',
  street: 'Gran Vía',
  streetId: 'gran-via',
  points: [
    [0.7, 0.95],
    [0.6, 0.6],
  ],
  bandNear: 0.03,
  bandFar: 0.012,
  minGapCars: null,
  updatedAt: '',
}

const onChanged = vi.fn()
const suggest = {
  'GET /api/admin/streets/suggest': { streets: [{ id: 'gran-via', name: 'Gran Vía' }] },
}

beforeEach(() => {
  vi.unstubAllGlobals()
  onChanged.mockClear()
  useToastStore.setState({ toasts: [] })
})

function canvas() {
  const svg = screen.getByTestId('zone-canvas')
  svg.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 400, height: 225, right: 400, bottom: 225, x: 0, y: 0 }) as DOMRect
  return svg
}

const click = (x: number, y: number) => fireEvent.click(canvas(), { clientX: x, clientY: y })

test('a view without zones starts drawing; double-click finishes and save applies it', async () => {
  const onDirtyChange = vi.fn()
  const calls = mockApi({
    ...suggest,
    'GET /api/admin/views/3/zones': [],
    'POST /api/admin/views/3/zones': { ...zone, id: 12, name: 'Curb 1' },
  })
  render(<ZoneEditor view={view} onDirtyChange={onDirtyChange} onChanged={onChanged} />)
  await screen.findByRole('button', { name: 'Save zone' })
  click(280, 214)
  click(240, 135)
  click(220, 90)
  fireEvent.doubleClick(canvas())
  expect(screen.getAllByTestId('zone-point')).toHaveLength(3)
  expect(screen.getByTestId('band-preview')).toBeInTheDocument()
  expect(onDirtyChange).toHaveBeenLastCalledWith(true)

  await userEvent.type(screen.getByLabelText('Street'), 'Gran Vía')
  await userEvent.click(screen.getByRole('button', { name: 'Save zone' }))
  const post = calls.find((c) => c.method === 'POST')!
  expect(post.body).toMatchObject({
    name: 'Curb 1',
    street: 'Gran Vía',
    bandNear: 0.03,
    minGapCars: null,
  })
  expect((post.body as Zone).points).toEqual([
    [0.7, 214 / 225],
    [0.6, 0.6],
    [0.55, 0.4],
  ])
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
  expect(useToastStore.getState().toasts[0].title).toBe('Zone “Curb 1” saved')
  expect(await screen.findByRole('button', { name: 'New zone' })).toBeInTheDocument()
  expect(onDirtyChange).toHaveBeenLastCalledWith(false)
})

test('keyboard: Backspace undoes the last point, Enter finishes the line', async () => {
  mockApi({ ...suggest, 'GET /api/admin/views/3/zones': [] })
  render(<ZoneEditor view={view} onChanged={onChanged} />)
  await screen.findByRole('button', { name: 'Save zone' })
  click(100, 100)
  click(150, 150)
  click(200, 200)
  fireEvent.keyDown(window, { key: 'Backspace' })
  expect(screen.getAllByTestId('zone-point')).toHaveLength(2)
  fireEvent.keyDown(window, { key: 'Enter' })
  expect(await screen.findByRole('button', { name: 'Remove point' })).toBeInTheDocument()
})

test('refuses to save a zone with fewer than two points', async () => {
  const calls = mockApi({ ...suggest, 'GET /api/admin/views/3/zones': [] })
  render(<ZoneEditor view={view} onChanged={onChanged} />)
  await screen.findByRole('button', { name: 'Save zone' })
  click(100, 100)
  await userEvent.click(screen.getByRole('button', { name: 'Save zone' }))
  expect(screen.getByRole('alert')).toHaveTextContent('at least two points')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})

test('edits an existing zone: drag a point, insert one, rename and save', async () => {
  const calls = mockApi({
    ...suggest,
    'GET /api/admin/views/3/zones': [zone],
    'PATCH /api/admin/zones/11': zone,
  })
  render(<ZoneEditor view={view} onChanged={onChanged} />)
  await userEvent.click(await screen.findByRole('button', { name: /Right curb/ }))
  const name = await screen.findByDisplayValue('Right curb')
  const svg = canvas()
  const [first] = screen.getAllByTestId('zone-point')
  fireEvent.pointerDown(first, { clientX: 280, clientY: 214, pointerId: 1 })
  fireEvent.pointerMove(svg, { clientX: 300, clientY: 200, pointerId: 1 })
  fireEvent.pointerUp(svg, { pointerId: 1 })
  fireEvent.click(screen.getByLabelText('Insert point after point 1'))
  expect(screen.getAllByTestId('zone-point')).toHaveLength(3)
  await userEvent.clear(name)
  await userEvent.type(name, 'Bakery side')
  await userEvent.click(screen.getByRole('button', { name: 'Save zone' }))
  const patch = calls.find((c) => c.method === 'PATCH')!
  expect(patch.body).toMatchObject({ name: 'Bakery side', street: 'Gran Vía' })
  expect((patch.body as Zone).points[0]).toEqual([0.75, 200 / 225])
  expect((patch.body as Zone).points).toHaveLength(3)
})

test('keeps at least two points and deletes a zone', async () => {
  const calls = mockApi({
    ...suggest,
    'GET /api/admin/views/3/zones': [zone],
    'DELETE /api/admin/zones/11': undefined,
  })
  render(<ZoneEditor view={view} onChanged={onChanged} />)
  await userEvent.click(await screen.findByRole('button', { name: /Right curb/ }))
  await screen.findByDisplayValue('Right curb')
  fireEvent.pointerDown(screen.getAllByTestId('zone-point')[0], { pointerId: 1 })
  expect(screen.getByRole('button', { name: 'Remove point' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Delete zone' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
})

test('requires a street and offers existing street names', async () => {
  const calls = mockApi({ ...suggest, 'GET /api/admin/views/3/zones': [] })
  render(<ZoneEditor view={view} />)
  await screen.findByRole('button', { name: 'Save zone' })
  click(100, 100)
  click(200, 200)
  fireEvent.doubleClick(canvas())
  await userEvent.click(screen.getByRole('button', { name: 'Save zone' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Choose the street')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)

  await userEvent.type(screen.getByLabelText('Street'), 'Gran')
  await waitFor(() =>
    expect(
      screen.getByTestId('street-suggestions').querySelector('option[value="Gran Vía"]'),
    ).not.toBeNull(),
  )
  expect(calls.some((c) => c.url === '/api/admin/streets/suggest?q=Gran')).toBe(true)
})

test('sends the admin token with every request', async () => {
  sessionStorage.setItem('freepark:admin-token', 'secret-token')
  const fetchSpy = vi.fn(async () => new Response(JSON.stringify([]), { status: 200 }))
  vi.stubGlobal('fetch', fetchSpy)
  render(<ZoneEditor view={view} />)
  await screen.findByRole('button', { name: 'Save zone' })
  const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toBe('/api/admin/views/3/zones')
  expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret-token')
  sessionStorage.clear()
})
