import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useFollowedStore, useStreetStore, type StreetSummary } from '@/entities/street'
import { healthy, street } from '@/test/streets'
import { StreetList } from './StreetList'

const load = (...streets: StreetSummary[]) =>
  act(() => useStreetStore.getState().apply({ type: 'streets', streets, generatedAt: 'now' }))

const names = (list: HTMLElement) =>
  within(list)
    .getAllByTestId('street-row')
    .map((row) => row.getAttribute('data-street'))

beforeEach(() => {
  useStreetStore.setState({ streets: null, health: null, connection: 'open' })
  useFollowedStore.setState({ ids: [], explained: true })
})
afterEach(() => vi.unstubAllGlobals())

test('loads without setup and lists free streets by count, the rest de-emphasised', () => {
  render(<StreetList />)
  expect(screen.getByText('Loading streets…')).toBeInTheDocument()
  load(
    street('colon', 'Colón', { status: 'full' }),
    street('urzaiz', 'Urzaiz', { status: 'free', freeSpaces: 1 }),
    street('gran-via', 'Gran Vía', { status: 'free', freeSpaces: 2 }),
  )
  expect(names(screen.getByRole('list', { name: 'Streets with free space' }))).toEqual([
    'gran-via',
    'urzaiz',
  ])
  expect(names(screen.getByRole('list', { name: 'Other streets' }))).toEqual(['colon'])
  expect(screen.getByRole('link', { name: /Gran Vía/ })).toHaveAttribute(
    'href',
    '/app/streets/gran-via',
  )
  expect(screen.getByLabelText('2 free spaces')).toBeInTheDocument()
})

test('a stale street is marked outdated with its age and no count', () => {
  render(<StreetList />)
  load(
    street('areal', 'Areal', {
      status: 'stale',
      freeSpaces: 3,
      updatedAt: new Date(Date.now() - 6 * 60_000).toISOString(),
    }),
  )
  const row = screen.getByTestId('street-row')
  expect(within(row).getByText('Outdated')).toBeInTheDocument()
  expect(within(row).getByText('6 min ago')).toBeInTheDocument()
  expect(within(row).getByLabelText('No current count')).toHaveTextContent('—')
})

test('a live update moves a street into the free group', () => {
  render(<StreetList />)
  load(street('colon', 'Colón'), street('urzaiz', 'Urzaiz'))
  expect(screen.queryByRole('list', { name: 'Streets with free space' })).toBeEmptyDOMElement()
  act(() =>
    useStreetStore.getState().apply({
      type: 'street',
      street: street('urzaiz', 'Urzaiz', { status: 'free', freeSpaces: 1 }),
    }),
  )
  expect(names(screen.getByRole('list', { name: 'Streets with free space' }))).toEqual(['urzaiz'])
})

test('explains an empty list and a stopped worker', () => {
  render(<StreetList />)
  load()
  expect(screen.getByText('No streets are being analysed yet.')).toBeInTheDocument()
  act(() => useStreetStore.getState().apply({ type: 'health', health: healthy({ up: false }) }))
  expect(screen.getByRole('status')).toHaveTextContent('may be outdated')
})

test('orders free streets by distance once location is granted', async () => {
  vi.stubGlobal('navigator', {
    ...navigator,
    geolocation: {
      getCurrentPosition: (ok: PositionCallback) =>
        ok({ coords: { latitude: 42.24, longitude: -8.72 } } as GeolocationPosition),
    },
  })
  render(<StreetList />)
  load(
    street('far', 'Far street', { status: 'free', freeSpaces: 5, lat: 42.2, lon: -8.6 }),
    street('near', 'Near street', { status: 'free', freeSpaces: 1, lat: 42.241, lon: -8.721 }),
  )
  const free = () => names(screen.getByRole('list', { name: 'Streets with free space' }))
  expect(free()).toEqual(['far', 'near'])
  await userEvent.click(screen.getByRole('button', { name: /Sort by distance/ }))
  expect(free()).toEqual(['near', 'far'])
  expect(screen.getByText(/· 1\d0 m/)).toBeInTheDocument()
})
