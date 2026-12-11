import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useToastStore } from '@/shared/ui'
import { mockApi } from '@/test/mockApi'
import { ConfigTransfer } from './ConfigTransfer'

const file = (text: string) => new File([text], 'config.json', { type: 'application/json' })

beforeEach(() => {
  vi.unstubAllGlobals()
  useToastStore.setState({ toasts: [] })
})

test('imports a configuration file', async () => {
  const onImported = vi.fn()
  const calls = mockApi({ 'POST /api/admin/import': { views: 2, zones: 5 } })
  render(<ConfigTransfer onImported={onImported} />)
  await userEvent.upload(
    screen.getByLabelText('Configuration file'),
    file('{"views":[],"zones":[]}'),
  )
  await waitFor(() => expect(onImported).toHaveBeenCalled())
  expect(calls[0].body).toEqual({ views: [], zones: [] })
  expect(useToastStore.getState().toasts[0].body).toBe('2 viewpoints and 5 zones.')
  expect(onImported).toHaveBeenCalled()
})

test('a rejected import shows why and changes nothing', async () => {
  const onImported = vi.fn()
  mockApi({
    'POST /api/admin/import': () =>
      new Response(JSON.stringify({ detail: 'zone 7 refers to missing view 3' }), { status: 422 }),
  })
  render(<ConfigTransfer onImported={onImported} />)
  await userEvent.upload(screen.getByLabelText('Configuration file'), file('{"zones":[{"id":7}]}'))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Import rejected: zone 7 refers to missing view 3',
  )
  expect(onImported).not.toHaveBeenCalled()
})

test('a file that is not JSON is refused before upload', async () => {
  const calls = mockApi({})
  render(<ConfigTransfer />)
  await userEvent.upload(screen.getByLabelText('Configuration file'), file('not json'))
  expect(await screen.findByRole('alert')).toHaveTextContent('not valid JSON')
  expect(calls).toHaveLength(0)
})

test('exports with the admin token as a downloaded file', async () => {
  sessionStorage.setItem('freepark:admin-token', 'tok')
  const calls = mockApi({ 'GET /api/admin/export': { views: [] } })
  const createObjectURL = vi.fn(() => 'blob:x')
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  render(<ConfigTransfer />)
  await userEvent.click(screen.getByRole('button', { name: 'Export configuration' }))
  expect(calls[0].url).toBe('/api/admin/export')
  expect(click).toHaveBeenCalled()
  click.mockRestore()
  sessionStorage.clear()
})
