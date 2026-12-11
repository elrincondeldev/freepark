import { useFollowedStore } from '@/entities/street'
import { requestNotificationPermission } from '@/shared/lib'
import { toast } from '@/shared/ui'

export const ALERTS_NEED_OPEN_APP =
  'Alerts arrive only while FreePark is open in a browser tab. Keep it open (it can be in the background).'
export const NOTIFICATIONS_BLOCKED =
  'Browser notifications are blocked, so alerts will only appear inside FreePark.'

/** Follow or unfollow a street; the first follow explains alerts and asks for permission. */
export async function followStreet(id: string, name: string): Promise<'followed' | 'unfollowed'> {
  const store = useFollowedStore.getState()
  const result = store.toggle(id)
  if (result === 'unfollowed') return result
  const first = !store.explained
  if (first) {
    store.markExplained()
    toast({ title: `Following ${name}`, body: ALERTS_NEED_OPEN_APP })
  }
  // Called from the click handler, so the permission prompt counts as a user gesture.
  const permission = await requestNotificationPermission()
  if (permission === 'denied' && first)
    toast({ title: 'Notifications blocked', body: NOTIFICATIONS_BLOCKED })
  else if (!first) toast({ title: `Following ${name}`, body: "We'll tell you when it has space." })
  return result
}
