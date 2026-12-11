import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import WebSocket from 'ws'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.js'
import { loadSettings } from '../src/config.js'

let app: FastifyInstance, root: string, url: string, now = Date.parse('2026-12-11T10:00:00Z'), zoneId = 0, viewId = 0
beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'freepark-ws-'))
  const fetchClient = async () => { throw new Error('external request') }
  app = await buildApp({ settings: loadSettings({ DATA_DIR: root, DETECTOR: 'fake' }), fetchClient, clock: () => now, live: { pollMs: 20, freshnessMs: 40 } })
  const view = app.ctx.repo.createView('47', 'Avenue'); viewId = view.id
  zoneId = app.ctx.repo.createZone(view.id, 'Left', [[0.1, 0.8], [0.9, 0.8]], 0.03, 0.03, null, 'Gran Vía').id
  await app.listen({ host: '127.0.0.1', port: 0 }); url = `ws://127.0.0.1:${(app.server.address() as { port: number }).port}/ws`
})
afterAll(async () => { await app.close(); await rm(root, { recursive: true, force: true }) })
async function open() {
  const socket = new WebSocket(url), messages: Record<string, unknown>[] = []
  socket.on('message', (data) => messages.push(JSON.parse(data.toString()) as Record<string, unknown>))
  await new Promise<void>((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject) })
  await vi.waitFor(() => expect(messages[0]).toMatchObject({ type: 'streets' }))
  return { socket, messages }
}
const close = (socket: WebSocket) => new Promise<void>((resolve) => { socket.once('close', () => resolve()); socket.close() })
const publish = (spaces: number, capturedAt: number) => app.ctx.results.writeZoneResults({ cameraId: '47', viewId, frameId: `${Math.round(capturedAt / 1000)}-aaaaaaaa`, capturedAt: new Date(capturedAt).toISOString() }, [{ zoneId, spaces, available: spaces ? [{ polygon: [[0.1, 0.8], [0.5, 0.8]], spaces }] : [], occupied: [] }])

describe('/ws live streets', () => {
  it('sends a snapshot on connect with streets and health', async () => {
    const { socket, messages } = await open()
    expect(messages[0]).toMatchObject({ type: 'streets', streets: [{ id: 'gran-via', status: 'no_data', freeSpaces: 0 }], health: { worker: { up: false } } })
    await close(socket)
  })
  it('pushes a street message when a space becomes free and when it goes stale', async () => {
    const { socket, messages } = await open()
    publish(2, now - 10_000)
    await vi.waitFor(() => expect(messages).toContainEqual({ type: 'street', street: expect.objectContaining({ id: 'gran-via', status: 'free', freeSpaces: 2 }) }))
    now += 300_000
    await vi.waitFor(() => expect(messages).toContainEqual({ type: 'street', street: expect.objectContaining({ id: 'gran-via', status: 'stale', freeSpaces: 0 }) }))
    await close(socket)
  })
  it('sends a full snapshot when the set of streets changes and health when the worker comes up', async () => {
    const { socket, messages } = await open()
    app.ctx.repo.createZone(viewId, 'Right', [[0.1, 0.9], [0.9, 0.9]], 0.03, 0.03, null, 'Urzaiz'); app.ctx.results.bumpConfig()
    await vi.waitFor(() => expect(messages.slice(1)).toContainEqual(expect.objectContaining({ type: 'streets', streets: expect.arrayContaining([expect.objectContaining({ id: 'urzaiz' })]) })))
    app.ctx.results.writeHeartbeat({ monitored: 3, detectionEnabled: true, budgetPerHour: 300 }, now)
    await vi.waitFor(() => expect(messages).toContainEqual({ type: 'health', health: expect.objectContaining({ worker: expect.objectContaining({ up: true }) }) }))
    await close(socket)
  })
  it('answers ping and ignores legacy and malformed messages', async () => {
    const { socket, messages } = await open()
    socket.send(JSON.stringify({ type: 'subscribe', cameras: ['47'], replicateApiKey: 'r8_x', clientId: 'abc' })); socket.send('not json'); socket.send(JSON.stringify({ type: 'ping' })); socket.send('ping')
    await vi.waitFor(() => expect(messages.filter((m) => m.type === 'pong')).toHaveLength(2))
    expect(messages.some((m) => m.type === 'error' || m.type === 'subscribed')).toBe(false)
    await close(socket)
  })
})
