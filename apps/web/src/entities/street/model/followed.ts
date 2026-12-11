import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { createSafeStorage } from '@/shared/lib'

interface FollowedState {
  ids: string[]
  /** the "alerts need the app open" explanation was shown */
  explained: boolean
  /** play a chime with alerts; off by default */
  sound: boolean
  storageAvailable: boolean
  toggle: (id: string) => 'followed' | 'unfollowed'
  prune: (existing: Iterable<string>) => void
  markExplained: () => void
  setSound: (sound: boolean) => void
}

export const FOLLOWED_STORAGE_KEY = 'freepark:followed-streets:v1'

export function createFollowedStore(getStorage?: () => Storage | undefined) {
  const { storage, available } = createSafeStorage(getStorage)
  return create<FollowedState>()(
    persist(
      (set, get) => ({
        ids: [],
        explained: false,
        sound: false,
        storageAvailable: available,
        toggle: (id) => {
          const following = get().ids.includes(id)
          set((s) => ({ ids: following ? s.ids.filter((x) => x !== id) : [...s.ids, id] }))
          return following ? 'unfollowed' : 'followed'
        },
        prune: (existing) => {
          const keep = new Set(existing)
          const ids = get().ids.filter((id) => keep.has(id))
          if (ids.length !== get().ids.length) set({ ids })
        },
        markExplained: () => set({ explained: true }),
        setSound: (sound) => set({ sound }),
      }),
      {
        name: FOLLOWED_STORAGE_KEY,
        storage: createJSONStorage(() => storage),
        partialize: ({ ids, explained, sound }) => ({ ids, explained, sound }),
      },
    ),
  )
}

export const useFollowedStore = createFollowedStore()
