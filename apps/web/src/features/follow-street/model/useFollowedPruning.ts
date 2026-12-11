import { useEffect } from 'react'
import { useFollowedStore, useStreetStore } from '@/entities/street'

/** Drops followed streets that no longer exist once a street list has loaded. */
export function useFollowedPruning() {
  const streets = useStreetStore((s) => s.streets)
  useEffect(() => {
    if (streets) useFollowedStore.getState().prune(Object.keys(streets))
  }, [streets])
}
