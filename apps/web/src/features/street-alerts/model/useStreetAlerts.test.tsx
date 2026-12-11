import { act, render } from '@testing-library/react'
import { useFollowedStore, useStreetStore, type StreetSummary } from '@/entities/street'
import { playChime } from '@/shared/lib'
import { useToastStore } from '@/shared/ui'
import { street } from '@/test/streets'
import { STREET_ALERT_COOLDOWN_MS } from './detectStreetAlerts'
import { useStreetAlerts } from './useStreetAlerts'

vi.mock('@/shared/lib', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  playChime: vi.fn(),
}))

const notifications: { title: string; body?: string }[] = []
class FakeNotification {
  static permission: NotificationPermission = 'granted'
  onclick: (() => void) | null = null
  constructor(title: string, options?: NotificationOptions) {
    notifications.push({ title, body: options?.body })
  }
  close() {}
}

function Alerts() {
  useStreetAlerts()
  return null
}

const urzaiz = (patch: Partial<StreetSummary>) => street('urzaiz', 'Urzaiz', patch)
const snapshot = (...streets: StreetSummary[]) =>
  act(() => useStreetStore.getState().apply({ type: 'streets', streets, generatedAt: 'now' }))
const update = (s: StreetSummary) =>
  act(() => useStreetStore.getState().apply({ type: 'street', street: s }))
const titles = () => useToastStore.getState().toasts.map((t) => t.title)

beforeEach(() => {
  vi.useFakeTimers()
  notifications.length = 0
  vi.mocked(playChime).mockClear()
  vi.stubGlobal('Notification', FakeNotification)
  useToastStore.setState({ toasts: [] })
  useStreetStore.setState({ streets: null })
  useFollowedStore.setState({ ids: ['urzaiz'], sound: false, explained: true })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('a followed street that becomes free shows a toast naming street and count', () => {
  render(<Alerts />)
  snapshot(urzaiz({ status: 'full' }))
  update(urzaiz({ status: 'free', freeSpaces: 1 }))
  expect(titles()).toEqual(['Urzaiz: 1 free space'])
  expect(playChime).not.toHaveBeenCalled()
})

test('no new alert when the count grows on an already free street', () => {
  render(<Alerts />)
  snapshot(urzaiz({ status: 'full' }))
  update(urzaiz({ status: 'free', freeSpaces: 1 }))
  update(urzaiz({ status: 'free', freeSpaces: 2 }))
  expect(titles()).toHaveLength(1)
})

test('the snapshot after reconnecting alerts once for a street that freed up meanwhile', () => {
  render(<Alerts />)
  snapshot(urzaiz({ status: 'full' }))
  act(() => useStreetStore.getState().setConnection('reconnecting'))
  snapshot(urzaiz({ status: 'free', freeSpaces: 1 }))
  snapshot(urzaiz({ status: 'free', freeSpaces: 1 }))
  expect(titles()).toEqual(['Urzaiz: 1 free space'])
})

test('flickering within the cooldown alerts once, after it alerts again', () => {
  render(<Alerts />)
  snapshot(urzaiz({ status: 'full' }))
  update(urzaiz({ status: 'free', freeSpaces: 1 }))
  update(urzaiz({ status: 'full' }))
  update(urzaiz({ status: 'free', freeSpaces: 1 }))
  expect(titles()).toHaveLength(1)
  act(() => vi.advanceTimersByTime(STREET_ALERT_COOLDOWN_MS))
  update(urzaiz({ status: 'full' }))
  update(urzaiz({ status: 'free', freeSpaces: 3 }))
  expect(titles().at(-1)).toBe('Urzaiz: 3 free spaces')
})

test('a browser notification is shown when permitted and the tab is hidden; sound plays when on', () => {
  useFollowedStore.setState({ sound: true })
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  render(<Alerts />)
  snapshot(urzaiz({ status: 'full' }))
  update(urzaiz({ status: 'free', freeSpaces: 1 }))
  expect(notifications.map((n) => n.title)).toEqual(['Urzaiz: 1 free space'])
  expect(playChime).toHaveBeenCalledTimes(1)
  visibility.mockRestore()
})

test('without permission only the in-app alert is shown', () => {
  FakeNotification.permission = 'denied'
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  render(<Alerts />)
  snapshot(urzaiz({ status: 'full' }))
  update(urzaiz({ status: 'free', freeSpaces: 1 }))
  expect(notifications).toHaveLength(0)
  expect(titles()).toHaveLength(1)
  visibility.mockRestore()
  FakeNotification.permission = 'granted'
})
