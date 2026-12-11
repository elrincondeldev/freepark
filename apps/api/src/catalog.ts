import { normalizeCameraId } from './camera-ids.js'
import { VIGO_CATALOG_URL } from './config.js'
import type { FetchLike } from './source.js'
import { USER_AGENT } from './source.js'

const CACHE_MS = 6 * 60 * 60 * 1000
const MAX_LISTING_BYTES = 8 * 1024 * 1024
export interface CatalogCity { id: 'vigo'; name: string; country: string; lat: number; lon: number; provider: string; scope: 'city' }
export interface CatalogCamera { id: string; name: string; lat: number; lon: number; input: string; previewUrl: string }
export interface Listing { cameras: CatalogCamera[]; reachable: boolean }
export const VIGO_CITY: CatalogCity = { id: 'vigo', name: 'Vigo', country: 'Spain', lat: 42.2328, lon: -8.7226, provider: 'Concello de Vigo open data', scope: 'city' }
export class CatalogError extends Error { constructor(message: string) { super(message); this.name = 'CatalogError' } }
const SMALL_WORDS = new Set(['a', 'al', 'con', 'de', 'del', 'el', 'en', 'la', 'las', 'los', 'y'])
function title(raw: string): string {
  const name = raw.trim().replace(/\s+/g, ' ')
  if (name !== name.toUpperCase()) return name
  return name.toLowerCase().split(' ').map((word, i) => i && SMALL_WORDS.has(word) ? word : word.replace(/^\p{L}/u, (c) => c.toUpperCase())).join(' ')
}
export function loadVigo(body: string): CatalogCamera[] {
  const items = JSON.parse(body) as unknown
  if (!Array.isArray(items)) throw new CatalogError('Vigo listing has an invalid shape')
  const cameras = new Map<string, CatalogCamera>()
  for (const item of items) {
    try {
      const value = item as Record<string, unknown>
      const id = normalizeCameraId(String(value.id))
      const lat = Number(value.lat), lon = Number(value.lon)
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
      cameras.set(id, { id, name: title(String(value.nombre || `Camera ${id}`)), lat, lon, input: id, previewUrl: `https://camaras.vigo.org/webcam/cam.php?id=${id}` })
    } catch { /* skip malformed entries */ }
  }
  return [...cameras.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export class CameraCatalog {
  readonly cities = { vigo: VIGO_CITY }
  private cached: { expires: number; listing: Listing } | undefined
  private pending: Promise<Listing> | undefined
  constructor(private readonly client: FetchLike = fetch, private readonly clock: () => number = Date.now) {}
  private city(cityId: string): CatalogCity {
    if (cityId !== 'vigo') throw new CatalogError('city not found')
    return VIGO_CITY
  }
  async cameras(cityId: string): Promise<CatalogCamera[]> { this.city(cityId); return (await this.listing()).cameras }
  async listing(cityId = 'vigo'): Promise<Listing> {
    this.city(cityId)
    if (this.cached && this.cached.expires > this.clock()) return this.cached.listing
    if (this.pending) return this.pending
    this.pending = this.load().then((listing) => {
      this.cached = { expires: this.clock() + CACHE_MS, listing }
      return listing
    }).catch((error) => {
      if (this.cached) return this.cached.listing
      throw error
    }).finally(() => { this.pending = undefined })
    return this.pending
  }
  private async load(): Promise<Listing> {
    let response: Response
    try { response = await this.client(VIGO_CATALOG_URL, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(20_000) }) }
    catch (error) { throw new CatalogError(`Vigo listing could not be reached: ${(error as Error).name}`) }
    if (response.status !== 200) throw new CatalogError(`Vigo listing returned status ${response.status}`)
    const body = await response.text()
    if (Buffer.byteLength(body) > MAX_LISTING_BYTES) throw new CatalogError('Vigo listing is too large')
    let cameras: CatalogCamera[]
    try { cameras = loadVigo(body) } catch (error) { throw error instanceof CatalogError ? error : new CatalogError('Vigo listing could not be read') }
    if (!cameras.length) throw new CatalogError('Vigo listing has no cameras')
    const step = Math.max(1, Math.floor(cameras.length / 3))
    const samples = cameras.filter((_, i) => i % step === 0).slice(0, 3)
    const checks = await Promise.all(samples.map(async (camera) => {
      try { const r = await this.client(camera.previewUrl, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(5000) }); const data = await r.clone().arrayBuffer(); return r.status === 200 && new Uint8Array(data, 0, Math.min(2, data.byteLength)).every((v, i) => v === [0xff, 0xd8][i]) }
      catch { return false }
    }))
    return { cameras, reachable: checks.some(Boolean) }
  }
}
