import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadSettings } from '../src/config.js'
import { startWorker } from '../src/worker.js'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true }))) })

describe('worker process', () => {
  it('starts with a fake detector and mocked Vigo source, beats and stops cleanly', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'freepark-worker-')); roots.push(root)
    const jpeg = await readFile(path.join(import.meta.dirname, 'fixtures', 'frames', '04_1791962918.jpg'))
    const fetchClient = vi.fn(async (input: string | URL) => {
      const url = String(input)
      if (url.startsWith('https://datos.vigo.org/')) return new Response(JSON.stringify([{ id: 4, nombre: 'PLAZA', lat: 42.2, lon: -8.7 }]))
      if (url.startsWith('https://camaras.vigo.org/')) return new Response(new Uint8Array(jpeg), { headers: { 'Last-Modified': 'Wed, 14 Oct 2026 07:17:51 GMT' } })
      throw new Error(`unexpected ${url}`)
    })
    const worker = await startWorker(loadSettings({ DATA_DIR: root, DETECTOR: 'fake', ACTIVE_POLL_SECONDS: '0.05', IDLE_POLL_SECONDS: '0.05' }), { fetch: fetchClient, heartbeatMs: 20, random: () => 0 })
    expect(worker.scheduler.monitors.size).toBe(1)
    const first = worker.results.heartbeat().at!
    await vi.waitFor(() => expect(worker.results.heartbeat().at).toBeGreaterThan(first))
    expect(worker.results.heartbeat()).toMatchObject({ monitored: 1, detectionEnabled: true, budgetPerHour: 300 })
    await vi.waitFor(() => expect(worker.results.camera('04')).toMatchObject({ online: true, status: 'unknown_view', lastFrameId: expect.any(String) }))
    await worker.stop()
  })
})
