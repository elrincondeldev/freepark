import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useFollowedStore } from '@/entities/street'
import { useToastStore } from '@/shared/ui'
import { ALERTS_NEED_OPEN_APP, NOTIFICATIONS_BLOCKED } from '../model/followStreet'
import { FollowButton } from './FollowButton'

function stubPermission(result: NotificationPermission) {
  const N = class {
    static permission: NotificationPermission = 'default'
    static requestPermission = vi.fn(async () => {
      N.permission = result
      return result
    })
  }
  vi.stubGlobal('Notification', N)
  return N
}

const bodies = () => useToastStore.getState().toasts.map((t) => t.body)

beforeEach(() => {
  localStorage.clear()
  useToastStore.setState({ toasts: [] })
  useFollowedStore.setState({ ids: [], explained: false, sound: false })
})
afterEach(() => vi.unstubAllGlobals())

test('the first follow explains that alerts need the app open and asks for permission', async () => {
  const N = stubPermission('granted')
  render(<FollowButton street={{ id: 'gran-via', name: 'Gran Vía' }} />)
  await userEvent.click(screen.getByRole('button', { name: 'Follow Gran Vía' }))
  expect(useFollowedStore.getState().ids).toEqual(['gran-via'])
  expect(screen.getByRole('button', { name: 'Stop following Gran Vía' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(bodies()).toContain(ALERTS_NEED_OPEN_APP)
  expect(N.requestPermission).toHaveBeenCalled()
  expect(localStorage.getItem('freepark:followed-streets:v1')).toContain('gran-via')
})

test('denied permission still follows and says alerts stay in the app', async () => {
  stubPermission('denied')
  render(<FollowButton street={{ id: 'urzaiz', name: 'Urzaiz' }} />)
  await userEvent.click(screen.getByRole('button', { name: 'Follow Urzaiz' }))
  await waitFor(() => expect(bodies()).toContain(NOTIFICATIONS_BLOCKED))
  expect(useFollowedStore.getState().ids).toEqual(['urzaiz'])
})

test('unfollowing removes the street', async () => {
  stubPermission('granted')
  useFollowedStore.setState({ ids: ['urzaiz'], explained: true })
  render(<FollowButton street={{ id: 'urzaiz', name: 'Urzaiz' }} />)
  await userEvent.click(screen.getByRole('button', { name: 'Stop following Urzaiz' }))
  expect(useFollowedStore.getState().ids).toEqual([])
})
