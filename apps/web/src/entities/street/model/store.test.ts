import { healthy, street } from '@/test/streets'
import { sortStreets, useStreetStore } from './store'

beforeEach(() =>
  useStreetStore.setState({
    streets: null,
    health: null,
    generatedAt: null,
    connection: 'connecting',
  }),
)

test('a snapshot loads every street and the health', () => {
  const { apply } = useStreetStore.getState()
  apply({
    type: 'streets',
    streets: [street('a', 'Gran Vía'), street('b', 'Urzaiz')],
    health: healthy(),
    generatedAt: 't1',
  })
  const s = useStreetStore.getState()
  expect(Object.keys(s.streets!)).toEqual(['a', 'b'])
  expect(s.health?.worker.up).toBe(true)
  expect(s.generatedAt).toBe('t1')
})

test('a street message updates or adds one street; health messages replace health', () => {
  const { apply } = useStreetStore.getState()
  apply({ type: 'streets', streets: [street('a', 'Gran Vía')], generatedAt: 't1' })
  apply({ type: 'street', street: street('a', 'Gran Vía', { status: 'free', freeSpaces: 2 }) })
  apply({ type: 'street', street: street('c', 'Colón') })
  apply({ type: 'health', health: healthy({ up: false }) })
  const s = useStreetStore.getState()
  expect(s.streets!.a.freeSpaces).toBe(2)
  expect(s.streets!.c.name).toBe('Colón')
  expect(s.health?.worker.up).toBe(false)
})

test('the snapshot after a reconnect replaces streets that changed or disappeared', () => {
  const { apply } = useStreetStore.getState()
  apply({
    type: 'streets',
    streets: [street('a', 'Gran Vía'), street('b', 'Urzaiz')],
    generatedAt: 't1',
  })
  apply({
    type: 'streets',
    streets: [street('a', 'Gran Vía', { status: 'free', freeSpaces: 1 })],
    generatedAt: 't2',
  })
  const s = useStreetStore.getState()
  expect(Object.keys(s.streets!)).toEqual(['a'])
  expect(s.streets!.a.status).toBe('free')
  expect(s.generatedAt).toBe('t2')
})

test('free streets come first by count, then the rest by name', () => {
  const sorted = sortStreets([
    street('c', 'Colón', { status: 'full' }),
    street('u', 'Urzaiz', { status: 'free', freeSpaces: 1 }),
    street('a', 'Areal', { status: 'stale', freeSpaces: 3 }),
    street('g', 'Gran Vía', { status: 'free', freeSpaces: 2 }),
  ])
  expect(sorted.map((s) => s.name)).toEqual(['Gran Vía', 'Urzaiz', 'Areal', 'Colón'])
})
