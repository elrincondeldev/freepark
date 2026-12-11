import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi } from '@/test/mockApi'
import { CandidatesPanel } from './CandidatesPanel'

const candidate = (id: number) => ({
  id,
  cameraId: '47',
  imageUrl: `/api/candidates/${id}.jpg?v=1`,
  sightings: 4,
  firstSeen: new Date(Date.now() - 3_600_000).toISOString(),
  lastSeen: new Date().toISOString(),
})
const view = {
  id: 9,
  cameraId: '47',
  name: 'Crossing',
  ignored: false,
  createdAt: '',
  referenceUrl: null,
  exemplarCount: 1,
  zoneCount: 0,
}

beforeEach(() => vi.unstubAllGlobals())

test('promotes a candidate with a name and opens it', async () => {
  let remaining = [candidate(1), candidate(2)]
  const onChanged = vi.fn()
  const calls = mockApi({
    'GET /api/admin/cameras/47/candidates': () => ({ candidates: remaining }),
    'POST /api/admin/candidates/1/promote': () => {
      remaining = [candidate(2)]
      return view
    },
  })
  render(<CandidatesPanel cameraId="47" onChanged={onChanged} />)
  expect(await screen.findAllByTestId('candidate')).toHaveLength(2)
  expect(screen.getAllByText(/Seen 4 times/)).toHaveLength(2)
  await userEvent.type(screen.getByLabelText('Name for viewpoint 1'), 'Crossing')
  await userEvent.click(screen.getAllByRole('button', { name: 'Save as viewpoint' })[0])
  expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Crossing' })
  await waitFor(() => expect(screen.getAllByTestId('candidate')).toHaveLength(1))
  expect(onChanged).toHaveBeenCalledWith(9)
})

test('ignores a candidate', async () => {
  let remaining = [candidate(1)]
  const calls = mockApi({
    'GET /api/admin/cameras/47/candidates': () => ({ candidates: remaining }),
    'POST /api/admin/candidates/1/ignore': () => {
      remaining = []
      return { ...view, ignored: true }
    },
  })
  render(<CandidatesPanel cameraId="47" />)
  await userEvent.click(await screen.findByRole('button', { name: 'Ignore' }))
  expect(calls.some((c) => c.method === 'POST' && c.url === '/api/admin/candidates/1/ignore')).toBe(
    true,
  )
  expect(await screen.findByText('Nothing to review.')).toBeInTheDocument()
})

test('deletes a candidate', async () => {
  let remaining = [candidate(1)]
  const calls = mockApi({
    'GET /api/admin/cameras/47/candidates': () => ({ candidates: remaining }),
    'DELETE /api/admin/candidates/1': () => {
      remaining = []
      return undefined
    },
  })
  render(<CandidatesPanel cameraId="47" />)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(true)
  expect(await screen.findByText('Nothing to review.')).toBeInTheDocument()
})
