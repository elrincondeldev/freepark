import { describe, expect, it } from 'vitest'
import type { View, Zone } from '../src/repository.js'
import type { ZoneResult } from '../src/results.js'
import { freshness, StreetIndex, type StreetData } from '../src/streets.js'

const NOW = Date.parse('2026-12-11T10:00:00Z'), limits = { freshSeconds: 240, expireSeconds: 900 }
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString()
const view = (id: number, cameraId: string): View => ({ id, cameraId, name: `View ${id}`, ignored: false, createdAt: 't' })
const zone = (id: number, viewId: number, streetId: string): Zone => ({ id, viewId, streetId, street: streetId, name: `Zone ${id}`, points: [[0, 0], [1, 1]], bandNear: 0.03, bandFar: 0.03, minGapCars: null, updatedAt: 't' })
const result = (zoneId: number, viewId: number, cameraId: string, spaces: number, age: number, frameId = `${zoneId}-aaaaaaaa`): ZoneResult => ({ zoneId, cameraId, viewId, frameId, capturedAt: ago(age), analysedAt: ago(age), spaces, available: spaces ? [{ polygon: [[0, 0], [1, 1]], spaces }] : [], occupied: [], seq: zoneId })
function index(results: ZoneResult[], extra: Partial<StreetData> = {}) {
  return new StreetIndex({
    streets: [{ id: 'gran-via', name: 'Gran Vía' }, { id: 'urzaiz', name: 'Urzaiz' }],
    views: [view(1, '47'), view(2, '34')],
    zones: [zone(1, 1, 'gran-via'), zone(2, 2, 'gran-via'), zone(3, 1, 'urzaiz')],
    cameras: new Map([['47', { name: 'Gran Vía Norte', lat: 42.2, lon: -8.7 }], ['34', { name: 'Gran Vía Sur', lat: 42.4, lon: -8.9 }]]),
    results, ...extra,
  }, NOW, limits)
}

describe('freshness', () => {
  it.each([[0, 'fresh'], [240, 'fresh'], [241, 'stale'], [900, 'stale'], [901, 'expired']] as const)('age %i s is %s', (age, expected) => {
    expect(freshness(ago(age), NOW, limits)).toBe(expected)
  })
  it('treats unparseable times as expired', () => { expect(freshness('nope', NOW, limits)).toBe('expired') })
})

describe('street summaries', () => {
  it.each([
    ['one fresh free and one stale free zone count only the fresh one', [result(1, 1, '47', 1, 10), result(2, 2, '34', 2, 300)], { freeSpaces: 1, status: 'free' }],
    ['fresh results without spaces are full', [result(1, 1, '47', 0, 10), result(2, 2, '34', 0, 20)], { freeSpaces: 0, status: 'full' }],
    ['only stale results are stale with the newest time', [result(1, 1, '47', 2, 300), result(2, 2, '34', 1, 600)], { freeSpaces: 0, status: 'stale', updatedAt: ago(300) }],
    ['expired results contribute nothing', [result(1, 1, '47', 3, 1000)], { freeSpaces: 0, status: 'no_data', updatedAt: null }],
    ['no results is no_data', [], { freeSpaces: 0, status: 'no_data', updatedAt: null }],
  ] as const)('%s', (_name, results, expected) => {
    expect(index([...results]).summaries().find((s) => s.id === 'gran-via')).toMatchObject(expected)
  })
  it('groups zones from two cameras into one street with approximate coordinates', () => {
    expect(index([]).summaries().find((s) => s.id === 'gran-via')).toEqual({ id: 'gran-via', name: 'Gran Vía', lat: 42.3, lon: -8.8, freeSpaces: 0, status: 'no_data', updatedAt: null, cameras: 2 })
  })
  it('lists every street that has zones and none without', () => {
    expect(index([], { streets: [{ id: 'gran-via', name: 'Gran Vía' }, { id: 'urzaiz', name: 'Urzaiz' }, { id: 'empty', name: 'Empty' }] }).summaries().map((s) => s.id)).toEqual(['gran-via', 'urzaiz'])
  })
  it('gives null coordinates when no camera position is known', () => {
    expect(index([], { cameras: new Map() }).summaries()[0]).toMatchObject({ lat: null, lon: null })
  })
})

describe('street detail', () => {
  it('returns the frame of each result with its polygons and freshness, skipping expired ones', () => {
    const detail = index([result(1, 1, '47', 2, 10, '100-aaaaaaaa'), result(2, 2, '34', 1, 1000)]).detail('gran-via')!
    expect(detail.street).toMatchObject({ freeSpaces: 2, status: 'free' })
    expect(detail.entries).toEqual([expect.objectContaining({ cameraId: '47', cameraName: 'Gran Vía Norte', viewName: 'View 1', frameId: '100-aaaaaaaa', frameUrl: '/api/cameras/47/frames/100-aaaaaaaa.jpg', freshness: 'fresh', freeSpaces: 2, zones: [expect.objectContaining({ zoneId: 1, spaces: 2, available: [{ polygon: [[0, 0], [1, 1]], spaces: 2 }] })] })])
  })
  it('keeps zones of another street out of the entry', () => {
    const detail = index([result(1, 1, '47', 1, 10, '100-aaaaaaaa'), result(3, 1, '47', 4, 10, '100-aaaaaaaa')]).detail('gran-via')!
    expect(detail.entries[0]!.zones.map((z) => z.zoneId)).toEqual([1])
  })
  it('returns null for unknown streets', () => { expect(index([]).detail('unknown-street')).toBeNull() })
})
