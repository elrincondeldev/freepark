import { useEffect } from 'react'
import { useFollowedStore, useStreetStore } from '@/entities/street'
import { paths } from '@/shared/config'
import { navigate, playChime, showBackgroundNotification } from '@/shared/lib'
import { toast } from '@/shared/ui'
import { describeStreetAlert, detectStreetAlerts, type StreetMemory } from './detectStreetAlerts'

/**
 * Alerts (toast, background browser notification, optional chime) when a followed street
 * gains free space. Mount once at the app root.
 */
export function useStreetAlerts() {
  useEffect(() => {
    const memory = new Map<string, StreetMemory>()
    const check = () => {
      const { streets } = useStreetStore.getState()
      if (!streets) return
      const { ids, sound } = useFollowedStore.getState()
      const alerts = detectStreetAlerts(memory, streets, ids, Date.now())
      for (const alert of alerts) {
        const title = describeStreetAlert(alert)
        const open = () => navigate(paths.street(alert.streetId))
        toast({ title, body: 'Tap to see where.', onSelect: open })
        showBackgroundNotification(title, 'Open FreePark to see where.', open)
        if (sound) playChime()
      }
    }
    check()
    const offStreets = useStreetStore.subscribe((s, prev) => s.streets !== prev.streets && check())
    const offFollowed = useFollowedStore.subscribe((s, prev) => s.ids !== prev.ids && check())
    return () => {
      offStreets()
      offFollowed()
    }
  }, [])
}
