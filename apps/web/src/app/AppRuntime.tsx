import { useStreetsLive } from '@/entities/street'
import { useFollowedPruning } from '@/features/follow-street'
import { useStreetAlerts } from '@/features/street-alerts'

/** Live street data, followed-street pruning and alerts for the public app. */
export function AppRuntime() {
  useStreetsLive()
  useFollowedPruning()
  useStreetAlerts()
  return null
}
