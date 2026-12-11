import { createHash } from 'node:crypto'
import { normalizeCameraId, vigoCameraUrl } from './camera-ids.js'

export const MAX_FRAME_BYTES = 5 * 1024 * 1024
export const USER_AGENT = 'FreePark/0.2 (+https://getfreepark.com)'
export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>
export interface Fetched {
  changed: boolean
  data: Buffer
  lastModified: string | null
  capturedEpoch: number
  sha256: string
}
const UNCHANGED: Fetched = { changed: false, data: Buffer.alloc(0), lastModified: null, capturedEpoch: 0, sha256: '' }
export class FetchError extends Error {
  constructor(message: string) { super(message); this.name = 'FetchError' }
}

async function readLimited(response: Response): Promise<Buffer> {
  const declared = Number(response.headers.get('content-length') ?? 0)
  if (declared > MAX_FRAME_BYTES) throw new FetchError('image exceeds 5 MB limit')
  if (!response.body) return Buffer.alloc(0)
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = response.body.getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_FRAME_BYTES) { await reader.cancel(); throw new FetchError('image exceeds 5 MB limit') }
    chunks.push(value)
  }
  return Buffer.concat(chunks, size)
}

export class SourceFetcher {
  constructor(private readonly client: FetchLike = fetch, private readonly timeoutSeconds = 10) {}
  url(cameraId: string): string { return vigoCameraUrl(cameraId) }

  async fetch(cameraId: string, lastModified: string | null = null, lastSha256: string | null = null): Promise<Fetched> {
    let url = this.url(normalizeCameraId(cameraId))
    let response: Response
    try {
      for (let redirects = 0; ; redirects++) {
        response = await this.client(url, {
          headers: { 'User-Agent': USER_AGENT, ...(lastModified ? { 'If-Modified-Since': lastModified } : {}) },
          redirect: 'manual', signal: AbortSignal.timeout(this.timeoutSeconds * 1000),
        })
        if (![301, 302, 303, 307, 308].includes(response.status)) break
        if (redirects >= 3) throw new FetchError('too many redirects')
        const location = response.headers.get('location')
        if (!location) throw new FetchError('redirect has no location')
        const next = new URL(location, url)
        if (next.origin !== new URL(vigoCameraUrl(cameraId)).origin || next.username || next.password) {
          throw new FetchError('camera redirected outside Vigo')
        }
        url = next.toString()
      }
      if (response.status === 304) return UNCHANGED
      if (response.status !== 200) throw new FetchError(`unexpected status ${response.status}`)
      const data = await readLimited(response)
      if (!data.length) throw new FetchError('empty response')
      if (data[0] !== 0xff || data[1] !== 0xd8) throw new FetchError('empty or non-JPEG response')
      const lm = response.headers.get('last-modified')
      const sha256 = createHash('sha256').update(data).digest('hex')
      if ((lm === null && lastSha256 === sha256) || (lm !== null && lm === lastModified)) return UNCHANGED
      const parsed = lm ? Date.parse(lm) : NaN
      return { changed: true, data, lastModified: lm, capturedEpoch: Number.isFinite(parsed) ? Math.floor(parsed / 1000) : Math.floor(Date.now() / 1000), sha256 }
    } catch (error) {
      if (error instanceof FetchError) throw error
      throw new FetchError(`request failed: ${(error as Error).name}`)
    }
  }
}
