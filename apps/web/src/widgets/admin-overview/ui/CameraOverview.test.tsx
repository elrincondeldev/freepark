import { render, screen, within } from '@testing-library/react'
import type { AdminCamera } from '@/entities/camera'
import { mockApi } from '@/test/mockApi'
import { CameraOverview } from './CameraOverview'
import { UsagePanel } from './UsagePanel'

const camera = (id: string, patch: Partial<AdminCamera> = {}): AdminCamera => ({
  id,
  name: `Camera ${id}`,
  lat: null,
  lon: null,
  online: true,
  status: 'ok',
  reason: null,
  viewId: 1,
  lastFrameId: 'f1',
  lastFrameUrl: `/api/cameras/${id}/frames/f1.jpg`,
  lastCapturedAt: new Date().toISOString(),
  lastMatchedAt: new Date().toISOString(),
  views: 2,
  zones: 3,
  candidates: 0,
  ...patch,
})

beforeEach(() => vi.unstubAllGlobals())

test('lists cameras with status, counts, pending candidates and stale matching', async () => {
  mockApi({
    'GET /api/admin/cameras': {
      cameras: [
        camera('47'),
        camera('34', { status: 'unknown_view', candidates: 2 }),
        camera('12', { lastMatchedAt: new Date(Date.now() - 3 * 3_600_000).toISOString() }),
        camera('08', { online: false }),
      ],
    },
  })
  render(<CameraOverview />)
  const rows = await screen.findAllByTestId('admin-camera')
  expect(rows[0]).toHaveAttribute('data-camera', '34') // pending review first
  const c34 = within(rows[0])
  expect(c34.getByText('2 pending candidates', { exact: false })).toBeInTheDocument()
  expect(c34.getByText('Unknown viewpoint')).toBeInTheDocument()
  expect(c34.getByRole('link')).toHaveAttribute('href', '/admin/cameras/34')
  const c12 = within(rows.find((r) => r.dataset.camera === '12')!)
  expect(c12.getByText('Not matched recently')).toBeInTheDocument()
  expect(
    within(rows.find((r) => r.dataset.camera === '08')!).getByText('Offline'),
  ).toBeInTheDocument()
  expect(
    within(rows.find((r) => r.dataset.camera === '47')!).getByText('Analysed'),
  ).toBeInTheDocument()
})

test('shows the detection budget as exhausted', async () => {
  mockApi({
    'GET /api/admin/usage': {
      lastHour: 120,
      last24h: 900,
      budgetPerHour: 120,
      perCamera: [{ cameraId: '47', count: 60 }],
    },
  })
  render(<UsagePanel />)
  expect(await screen.findByText('Budget exhausted')).toBeInTheDocument()
  expect(screen.getByText(/of 120 this hour/)).toBeInTheDocument()
})
