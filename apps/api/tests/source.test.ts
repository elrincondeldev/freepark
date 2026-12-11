import { describe, expect, it, vi } from 'vitest'
import { FetchError, SourceFetcher } from '../src/source.js'

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)])
const LM = 'Wed, 14 Oct 2026 07:17:51 GMT'
const response = (body: BodyInit | null = JPEG, init: ResponseInit = {}) => new Response(body, init)

describe('SourceFetcher', () => {
  it('fetches only the canonical Vigo URL and parses Last-Modified', async () => {
    const client = vi.fn().mockResolvedValue(response(JPEG, { headers: { 'Last-Modified': LM } }))
    const result = await new SourceFetcher(client).fetch('4')
    expect(client.mock.calls[0]?.[0]).toBe('https://camaras.vigo.org/webcam/cam.php?id=04')
    expect(result.changed).toBe(true)
    expect(result.data).toEqual(JPEG)
    expect(result.capturedEpoch).toBe(1791962271)
  })
  it('uses conditional headers and handles 304', async () => {
    const client = vi.fn().mockResolvedValue(response(null, { status: 304 }))
    const result = await new SourceFetcher(client).fetch('47', LM)
    expect(result.changed).toBe(false)
    expect((client.mock.calls[0]?.[1]?.headers as Record<string, string>)['If-Modified-Since']).toBe(LM)
  })
  it('deduplicates by hash and by Last-Modified', async () => {
    const client = vi.fn().mockImplementation(() => Promise.resolve(response()))
    const fetcher = new SourceFetcher(client)
    const first = await fetcher.fetch('47')
    expect((await fetcher.fetch('47', null, first.sha256)).changed).toBe(false)
    client.mockResolvedValue(response(JPEG, { headers: { 'Last-Modified': LM } }))
    expect((await fetcher.fetch('47', LM)).changed).toBe(false)
  })
  it.each([0, 200, 503])('rejects invalid responses with status/body %s', async (status) => {
    const body = status === 200 ? '<html>oops</html>' : status === 0 ? '' : JPEG
    const client = vi.fn().mockResolvedValue(response(body, status ? { status } : {}))
    await expect(new SourceFetcher(client).fetch('47')).rejects.toThrow(FetchError)
  })
  it('rejects oversized declared bodies', async () => {
    const client = vi.fn().mockResolvedValue(response(JPEG, { headers: { 'Content-Length': String(6 * 1024 * 1024) } }))
    await expect(new SourceFetcher(client).fetch('47')).rejects.toThrow('5 MB')
  })
  it('rejects redirects to external hosts without fetching them', async () => {
    const client = vi.fn().mockResolvedValue(response(null, { status: 302, headers: { Location: 'https://example.com/x.jpg' } }))
    await expect(new SourceFetcher(client).fetch('47')).rejects.toThrow('outside Vigo')
    expect(client).toHaveBeenCalledTimes(1)
  })
  it('converts network failures to FetchError', async () => {
    const client = vi.fn().mockRejectedValue(new DOMException('slow', 'TimeoutError'))
    await expect(new SourceFetcher(client).fetch('47')).rejects.toThrow('TimeoutError')
  })
  it('rejects a custom ID before any request', async () => {
    const client = vi.fn()
    await expect(new SourceFetcher(client).fetch('c_0123456789abcdef01234567')).rejects.toThrow()
    expect(client).not.toHaveBeenCalled()
  })
})
