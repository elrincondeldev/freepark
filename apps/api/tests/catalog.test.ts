import { describe, expect, it, vi } from 'vitest'
import { CameraCatalog, CatalogError, loadVigo, VIGO_CITY } from '../src/catalog.js'
import { VIGO_CATALOG_URL } from '../src/config.js'

const listing = JSON.stringify([{ id: 4, nombre: 'PLAZA DE ESPAÑA', lat: 42.2, lon: -8.7 }, { id: 4, nombre: 'Duplicada', lat: 1, lon: 2 }, { id: 'bad', nombre: 'Bad', lat: 0, lon: 0 }, { id: 47, nombre: 'Gran Vía', lat: 42.21, lon: -8.71 }])
const jpeg = new Uint8Array([0xff, 0xd8, 0xff])
function client() {
  return vi.fn().mockImplementation((url: string) => Promise.resolve(url === VIGO_CATALOG_URL ? new Response(listing) : new Response(jpeg)))
}
describe('Vigo catalogue', () => {
  it('parses, deduplicates and canonicalizes official entries', () => {
    const cameras = loadVigo(listing)
    expect(cameras).toHaveLength(2)
    expect(cameras.map((c) => c.id)).toEqual(['04', '47'])
    expect(cameras.every((c) => c.input === c.id && c.previewUrl.startsWith('https://camaras.vigo.org/'))).toBe(true)
  })
  it('exposes only Vigo and caches its listing', async () => {
    const http = client(), catalog = new CameraCatalog(http)
    expect(Object.values(catalog.cities)).toEqual([VIGO_CITY])
    expect((await catalog.listing()).reachable).toBe(true)
    await catalog.cameras('vigo')
    expect(http.mock.calls.filter(([url]) => url === VIGO_CATALOG_URL)).toHaveLength(1)
    await expect(catalog.listing('madrid')).rejects.toThrow('city not found')
  })
  it('serves stale data on refresh failure', async () => {
    let now = 0
    const http = client(), catalog = new CameraCatalog(http, () => now)
    await catalog.listing()
    now = 7 * 60 * 60 * 1000
    http.mockRejectedValue(new Error('offline'))
    expect((await catalog.listing()).cameras).toHaveLength(2)
  })
  it('fails with a catalog error when no cached listing exists', async () => {
    const catalog = new CameraCatalog(vi.fn().mockResolvedValue(new Response('', { status: 503 })))
    await expect(catalog.listing()).rejects.toThrow(CatalogError)
  })
})
