import type { StreetSummary } from '@/entities/street'
import { street } from '@/test/streets'
import {
  describeStreetAlert,
  detectStreetAlerts,
  STREET_ALERT_COOLDOWN_MS,
  type StreetMemory,
} from './detectStreetAlerts'

const urzaiz = (patch: Partial<StreetSummary>) => ({ urzaiz: street('urzaiz', 'Urzaiz', patch) })

test('full → free alerts with the street name and count; the first sighting does not', () => {
  const memory = new Map<string, StreetMemory>()
  expect(detectStreetAlerts(memory, urzaiz({ status: 'full' }), ['urzaiz'], 0)).toEqual([])
  const alerts = detectStreetAlerts(
    memory,
    urzaiz({ status: 'free', freeSpaces: 1 }),
    ['urzaiz'],
    1000,
  )
  expect(alerts.map(describeStreetAlert)).toEqual(['Urzaiz: 1 free space'])
})

test('a growing count on an already free street does not alert again', () => {
  const memory = new Map<string, StreetMemory>()
  detectStreetAlerts(memory, urzaiz({ status: 'free', freeSpaces: 1 }), ['urzaiz'], 0)
  expect(
    detectStreetAlerts(memory, urzaiz({ status: 'free', freeSpaces: 2 }), ['urzaiz'], 1),
  ).toEqual([])
})

test('only followed streets alert', () => {
  const memory = new Map<string, StreetMemory>()
  detectStreetAlerts(memory, urzaiz({ status: 'full' }), [], 0)
  expect(detectStreetAlerts(memory, urzaiz({ status: 'free', freeSpaces: 1 }), [], 1)).toEqual([])
})

test('flickering within the cooldown alerts once', () => {
  const memory = new Map<string, StreetMemory>()
  const ids = ['urzaiz']
  detectStreetAlerts(memory, urzaiz({ status: 'full' }), ids, 0)
  expect(
    detectStreetAlerts(memory, urzaiz({ status: 'free', freeSpaces: 1 }), ids, 1_000),
  ).toHaveLength(1)
  detectStreetAlerts(memory, urzaiz({ status: 'full' }), ids, 2_000)
  expect(detectStreetAlerts(memory, urzaiz({ status: 'free', freeSpaces: 1 }), ids, 3_000)).toEqual(
    [],
  )
  detectStreetAlerts(memory, urzaiz({ status: 'full' }), ids, 4_000)
  expect(
    detectStreetAlerts(
      memory,
      urzaiz({ status: 'free', freeSpaces: 1 }),
      ids,
      1_000 + STREET_ALERT_COOLDOWN_MS,
    ),
  ).toHaveLength(1)
})
