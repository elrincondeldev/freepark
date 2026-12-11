import type { Health, StreetSummary } from '@/entities/street'

export const street = (
  id: string,
  name: string,
  patch: Partial<StreetSummary> = {},
): StreetSummary => ({
  id,
  name,
  lat: null,
  lon: null,
  freeSpaces: 0,
  status: 'full',
  updatedAt: new Date().toISOString(),
  cameras: 1,
  ...patch,
})

export const healthy = (patch: Partial<Health['worker']> = {}): Health => ({
  status: 'ok',
  worker: { up: true, lastHeartbeat: new Date().toISOString(), ...patch },
  cameras: { monitored: 10, offline: 0 },
  detection: { enabled: true, usedLastHour: 3, budgetPerHour: 120 },
})
