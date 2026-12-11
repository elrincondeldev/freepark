import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminCamera } from '@/entities/camera'
import { mockApi } from '@/test/mockApi'
import { CameraWorkspace } from './CameraWorkspace'

const camera: AdminCamera = {
  id: '47',
  name: 'Gran Vía / Urzaiz',
  lat: 42.23,
  lon: -8.72,
  online: true,
  status: 'unknown_view',
  reason: null,
  viewId: null,
  lastFrameId: 'f-9',
  lastFrameUrl: '/api/cameras/47/frames/f-9.jpg',
  lastCapturedAt: new Date().toISOString(),
  lastMatchedAt: null,
  views: 1,
  zones: 2,
  candidates: 0,
}

beforeEach(() => vi.unstubAllGlobals())

test('shows the newest image, viewpoints and candidates; probing replaces the image', async () => {
  const calls = mockApi({
    'GET /api/admin/cameras/47/views': [],
    'GET /api/admin/cameras/47/candidates': { candidates: [] },
    'GET /api/admin/cameras/47/probe': {
      cameraId: '47',
      frameId: 'f-10',
      capturedAt: new Date().toISOString(),
      url: '/api/cameras/47/frames/f-10.jpg',
    },
    'GET /api/admin/cameras/47': camera,
    'POST /api/admin/cameras/47/reanalyze': { cameraId: '47', queued: true },
  })
  render(<CameraWorkspace cameraId="47" />)
  const img = await screen.findByRole('img', { name: 'Newest image of Gran Vía / Urzaiz' })
  expect(img).toHaveAttribute('src', '/api/cameras/47/frames/f-9.jpg')
  expect(screen.getByText('The camera is showing a new view')).toBeInTheDocument()
  expect(await screen.findByText('Nothing to review.')).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Fetch new image' }))
  expect(await screen.findByRole('img', { name: /Newest image/ })).toHaveAttribute(
    'src',
    '/api/cameras/47/frames/f-10.jpg',
  )
  await userEvent.click(screen.getByRole('button', { name: 'Re-analyse now' }))
  expect(calls.some((c) => c.url === '/api/admin/cameras/47/reanalyze?fresh=true')).toBe(true)
})
