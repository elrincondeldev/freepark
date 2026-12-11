import { create } from 'zustand'
import type { ConnectionState } from '@/shared/lib'
import type { Health, StreetMessage, StreetSummary } from './types'

interface StreetState {
  /** by id; null until the first snapshot */
  streets: Record<string, StreetSummary> | null
  health: Health | null
  generatedAt: string | null
  connection: ConnectionState
  apply: (message: StreetMessage) => void
  setConnection: (state: ConnectionState) => void
}

export const useStreetStore = create<StreetState>()((set) => ({
  streets: null,
  health: null,
  generatedAt: null,
  connection: 'connecting',
  apply: (message) =>
    set((s) => {
      switch (message.type) {
        case 'streets':
          // A snapshot replaces everything: streets that disappeared while offline go away.
          return {
            streets: Object.fromEntries(message.streets.map((st) => [st.id, st])),
            generatedAt: message.generatedAt,
            health: message.health ?? s.health,
          }
        case 'street':
          return { streets: { ...(s.streets ?? {}), [message.street.id]: message.street } }
        case 'health':
          return { health: message.health }
        default:
          return s
      }
    }),
  setConnection: (connection) => set({ connection }),
}))

/** Free streets first (most spaces first), then the rest by name. */
export function sortStreets(streets: StreetSummary[]): StreetSummary[] {
  return [...streets].sort((a, b) => {
    const fa = isFree(a)
    const fb = isFree(b)
    if (fa !== fb) return fa ? -1 : 1
    if (fa && a.freeSpaces !== b.freeSpaces) return b.freeSpaces - a.freeSpaces
    return a.name.localeCompare(b.name, 'es')
  })
}

export const isFree = (s: Pick<StreetSummary, 'status' | 'freeSpaces'>) =>
  s.status === 'free' && s.freeSpaces > 0
