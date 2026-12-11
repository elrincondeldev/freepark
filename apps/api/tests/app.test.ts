import { Writable } from 'node:stream'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Analyzer } from '../src/analyzer.js'
import { buildApp } from '../src/app.js'
import { loadSettings } from '../src/config.js'
import { FakeDetector } from '../src/detection.js'

const TOKEN = 'a'.repeat(40), auth = { authorization: `Bearer ${TOKEN}` }
let app: FastifyInstance, root: string, jpeg: Buffer, now = Date.parse('2026-12-11T10:00:00Z'), logs = ''
const fetchClient = async (input: string | URL) => {
  const url = String(input)
  if (url.startsWith('https://datos.vigo.org/')) return new Response(JSON.stringify([{ id: 4, nombre: 'PLAZA DE ESPAÑA', lat: 42.2, lon: -8.7 }, { id: 47, nombre: 'GRAN VIA', lat: 42.3, lon: -8.8 }]))
  if (url.startsWith('https://camaras.vigo.org/')) return new Response(new Uint8Array(jpeg), { headers: { 'Last-Modified': 'Wed, 14 Oct 2026 07:17:51 GMT' } })
  throw new Error(`unexpected external request ${url}`)
}
beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'freepark-app-'))
  jpeg = await readFile(path.join(import.meta.dirname, 'fixtures', 'frames', '04_1791962918.jpg'))
  const stream = new Writable({ write(chunk, _encoding, done) { logs += String(chunk); done() } })
  app = await buildApp({ settings: loadSettings({ DATA_DIR: root, DETECTOR: 'fake', ADMIN_TOKEN: TOKEN, AVAILABLE_CONFIRM_FRAMES: '1' }), fetchClient, clock: () => now, logger: { level: 'info', stream } })
})
afterAll(async () => { await app.close(); await rm(root, { recursive: true, force: true }) })
const get = (url: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers })
const admin = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => app.inject({ method, url: `/api/admin${url}`, headers: auth, ...(payload ? { payload } : {}) })

describe('public API', () => {
  it('serves CORS and JSON errors, and has no session-era or write routes', async () => {
    const cors = await app.inject({ method: 'OPTIONS', url: '/api/health', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'GET' } }); expect(cors.statusCode).toBe(204)
    for (const [method, url] of [['GET', '/api/state'], ['POST', '/api/state'], ['GET', '/api/cameras/probe?input=4'], ['POST', '/api/cameras/04/views'], ['POST', '/api/views/1/zones'], ['POST', '/api/cameras/04/reanalyze']] as const) {
      const response = await app.inject({ method, url, ...(method === 'POST' ? { payload: {} } : {}) }); expect(response.statusCode, url).toBe(404); expect(response.json()).toHaveProperty('detail')
    }
  })
  it('lists only Vigo in the catalogue', async () => {
    expect((await get('/api/catalog/cities')).json()).toEqual([expect.objectContaining({ id: 'vigo' })])
    expect((await get('/api/catalog/cities/madrid/cameras')).statusCode).toBe(404)
    expect((await get('/api/catalog/cities/vigo/cameras')).json().cameras.map((c: { id: string }) => c.id)).toEqual(['47', '04'])
  })
  it('reports the worker down without a recent heartbeat', async () => {
    expect((await get('/api/health')).json()).toMatchObject({ status: 'degraded', worker: { up: false, lastHeartbeat: null }, detection: { enabled: false, budgetPerHour: 300 } })
    app.ctx.results.writeHeartbeat({ monitored: 12, detectionEnabled: true, budgetPerHour: 300 }, now - 5000)
    expect((await get('/api/health')).json()).toEqual({ status: 'ok', worker: { up: true, lastHeartbeat: new Date(now - 5000).toISOString() }, cameras: { monitored: 12, offline: 0 }, detection: { enabled: true, usedLastHour: 0, budgetPerHour: 300 } })
    now += 60_000
    expect((await get('/api/health')).json()).toMatchObject({ status: 'degraded', worker: { up: false }, cameras: { monitored: 0 } })
  })
  it('returns 404 for unknown streets', async () => { expect((await get('/api/streets/unknown-street')).statusCode).toBe(404) })
})

describe('admin authentication', () => {
  it('rejects missing and wrong tokens and accepts the right one', async () => {
    expect((await get('/api/admin/session')).statusCode).toBe(401)
    expect((await get('/api/admin/session', { authorization: 'Bearer wrong' })).statusCode).toBe(401)
    expect((await get('/api/admin/session', auth)).json()).toEqual({ ok: true })
  })
  it('blocks an address after ten failures', async () => {
    const attempt = (authorization: string) => app.inject({ method: 'GET', url: '/api/admin/session', headers: { authorization }, remoteAddress: '10.9.9.9' })
    for (let i = 0; i < 10; i++) expect((await attempt('Bearer nope')).statusCode).toBe(401)
    expect((await attempt(`Bearer ${TOKEN}`)).statusCode).toBe(429)
    expect((await get('/api/admin/session', auth)).statusCode).toBe(200)
  })
  it('never writes the token to the logs', () => { expect(logs).not.toContain(TOKEN) })
  it('is absent when no admin token is configured', async () => {
    const plain = await buildApp({ settings: loadSettings({ DATA_DIR: path.join(root, 'plain'), DETECTOR: 'fake' }), fetchClient })
    expect((await plain.inject({ method: 'GET', url: '/api/admin/session', headers: auth })).statusCode).toBe(404)
    await plain.close()
  })
})

describe('admin configuration and public streets', () => {
  let frameId = '', viewId = 0, zoneId = 0
  it('probes a camera and creates a viewpoint from its image', async () => {
    const probe = await admin('GET', '/cameras/4/probe'); expect(probe.statusCode).toBe(200); frameId = probe.json().frameId
    expect((await get(probe.json().url)).headers['cache-control']).toContain('immutable')
    const version = app.ctx.results.configVersion()
    const created = await admin('POST', '/cameras/04/views', { frameId, name: 'North' }); expect(created.statusCode).toBe(201)
    viewId = created.json().id; expect(created.json()).toMatchObject({ cameraId: '04', name: 'North', ignored: false, exemplarCount: 1, zoneCount: 0 })
    expect(app.ctx.results.configVersion()).toBeGreaterThan(version)
    expect((await get(created.json().referenceUrl)).statusCode).toBe(200)
  })
  it('requires a valid street on zones', async () => {
    const base = { name: 'Curb', points: [[0.1, 0.8], [0.9, 0.8]], bandNear: 0.03, bandFar: 0.03 }
    expect((await admin('POST', `/views/${viewId}/zones`, base)).statusCode).toBe(422)
    expect((await admin('POST', `/views/${viewId}/zones`, { ...base, street: 'x'.repeat(81) })).statusCode).toBe(422)
    expect((await admin('POST', `/views/${viewId}/zones`, { ...base, street: ' !! ' })).statusCode).toBe(422)
    const zone = await admin('POST', `/views/${viewId}/zones`, { ...base, street: 'Plaza de España' }); expect(zone.statusCode).toBe(201)
    zoneId = zone.json().id; expect(zone.json()).toMatchObject({ street: 'Plaza de España', streetId: 'plaza-de-espana' })
    expect((await admin('GET', '/streets/suggest?q=plaza')).json()).toEqual({ streets: [{ id: 'plaza-de-espana', name: 'Plaza de España' }] })
  })
  it('uses the saved zone on the next analysed image and publishes it by street', async () => {
    const ctx = app.ctx, settings = loadSettings({ DETECTOR: 'fake', AVAILABLE_CONFIRM_FRAMES: '1' })
    const capturedAt = new Date(now - 30_000).toISOString()
    const analysis = await new Analyzer(settings, ctx.repo, ctx.views, new FakeDetector(undefined, []), { results: ctx.results }).analyze({ cameraId: '04', frameId, capturedAt, data: jpeg })
    expect(analysis).toMatchObject({ status: 'ok', viewId, totalAvailable: 5 })
    const streets = (await get('/api/streets')).json()
    expect(streets.streets).toEqual([{ id: 'plaza-de-espana', name: 'Plaza de España', lat: 42.2, lon: -8.7, freeSpaces: 5, status: 'free', updatedAt: capturedAt, cameras: 1 }])
    ctx.results.updateCamera('04', { lastFrameId: '999-bbbbbbbb', lastCapturedAt: new Date(now).toISOString(), status: 'unknown_view', viewId: null })
    const detail = (await get('/api/streets/plaza-de-espana')).json()
    expect(detail.entries).toEqual([expect.objectContaining({ cameraId: '04', cameraName: 'Plaza de España', viewName: 'North', frameId, frameUrl: `/api/cameras/04/frames/${frameId}.jpg`, freshness: 'fresh', freeSpaces: 5 })])
    expect(detail.entries[0].zones[0]).toMatchObject({ zoneId, name: 'Curb', spaces: 5 })
  })
  it('shows cameras with status, counts and candidates', async () => {
    const ctx = app.ctx
    await ctx.candidates.record('47', await ctx.views.describe(await readFile(path.join(import.meta.dirname, 'fixtures', 'frames', '47_1791962972.jpg'))), await readFile(path.join(import.meta.dirname, 'fixtures', 'frames', '47_1791962972.jpg')))
    await ctx.candidates.record('47', await ctx.views.describe(await readFile(path.join(import.meta.dirname, 'fixtures', 'frames', '34_1791962940.jpg'))), await readFile(path.join(import.meta.dirname, 'fixtures', 'frames', '34_1791962940.jpg')))
    const list = (await admin('GET', '/cameras')).json().cameras
    expect(list.map((c: { id: string }) => c.id)).toEqual(['47', '04'])
    expect(list.find((c: { id: string }) => c.id === '04')).toMatchObject({ name: 'Plaza de España', online: true, status: 'unknown_view', lastFrameId: '999-bbbbbbbb', lastFrameUrl: '/api/cameras/04/frames/999-bbbbbbbb.jpg', views: 1, zones: 1, candidates: 0 })
    expect((await admin('GET', '/cameras/47')).json()).toMatchObject({ id: '47', candidates: 2, views: 0 })
  })
  it('promotes, ignores and deletes candidates', async () => {
    const candidates = (await admin('GET', '/cameras/47/candidates')).json().candidates
    expect(candidates).toHaveLength(2); expect((await get(candidates[0].imageUrl)).statusCode).toBe(200)
    const promoted = await admin('POST', `/candidates/${candidates[0].id}/promote`, { name: 'Towards port' }); expect(promoted.statusCode).toBe(201)
    expect(promoted.json()).toMatchObject({ cameraId: '47', name: 'Towards port', ignored: false })
    const ignored = await admin('POST', `/candidates/${candidates[1].id}/ignore`); expect(ignored.statusCode).toBe(201); expect(ignored.json().ignored).toBe(true)
    expect((await admin('GET', '/cameras/47/candidates')).json().candidates).toEqual([])
    expect((await admin('DELETE', `/candidates/${candidates[0].id}`)).statusCode).toBe(404)
    expect((await admin('PATCH', `/views/${ignored.json().id}`, { ignored: false })).json().ignored).toBe(false)
  })
  it('queues a reanalysis for the worker and reports usage', async () => {
    const response = await admin('POST', '/cameras/04/reanalyze?fresh=true'); expect(response.statusCode).toBe(202)
    expect(app.ctx.results.takeRequests()).toEqual([expect.objectContaining({ cameraId: '04', fresh: true })])
    app.ctx.budget.tryAcquire('04')
    expect((await admin('GET', '/usage')).json()).toEqual({ lastHour: 1, last24h: 1, budgetPerHour: 300, perCamera: [{ cameraId: '04', count: 1 }] })
  })
  it('exports and re-imports the configuration', async () => {
    const exported = await admin('GET', '/export'); expect(exported.statusCode).toBe(200)
    const body = exported.json(); expect(body).toMatchObject({ format: 'freepark-config', version: 2 }); expect(body.exemplars[0].image).toBeTruthy(); expect(body.exemplars[0].frame_path).toBeUndefined()
    expect(body.zones[0].street).toBe('Plaza de España')
    expect((await admin('POST', '/import', body)).json()).toEqual({ views: 3, zones: 1 })
    expect((await get('/api/streets')).json().streets.map((s: { id: string }) => s.id)).toEqual(['plaza-de-espana'])
  })
  it('imports a legacy browser snapshot, naming streets after zones, and rejects invalid ones atomically', async () => {
    const image = jpeg.toString('base64')
    const legacy = { generation: 'g1', snapshot: { views: [{ id: 1, camera_id: '47', name: 'Avenue', created_at: '2026-10-01T00:00:00Z' }], exemplars: [{ id: 1, view_id: 1, is_reference: true, brightness: 120, ref_homography: null, image }], zones: [{ id: 1, view_id: 1, name: 'Gran Vía', points: [[0.1, 0.8], [0.9, 0.8]], band_near: 0.03, band_far: 0.03, min_gap_cars: null, updated_at: '2026-10-01T00:00:00Z' }], samples: {} } }
    expect((await admin('POST', '/import', legacy)).json()).toEqual({ views: 1, zones: 1 })
    expect((await admin('GET', '/cameras/47/views')).json()).toEqual([expect.objectContaining({ name: 'Avenue' })])
    expect((await get('/api/streets')).json().streets).toEqual([expect.objectContaining({ id: 'gran-via', name: 'Gran Vía', status: 'no_data' })])
    const orphan = { ...legacy.snapshot, zones: [{ ...legacy.snapshot.zones[0], view_id: 9 }] }
    const duplicate = { ...legacy.snapshot, views: [legacy.snapshot.views[0], legacy.snapshot.views[0]] }
    const foreign = { ...legacy.snapshot, views: [{ ...legacy.snapshot.views[0], camera_id: 'c_0123456789abcdef01234567' }] }
    for (const bad of [orphan, duplicate, foreign]) expect((await admin('POST', '/import', bad)).statusCode).toBe(400)
    expect((await admin('GET', '/cameras/47/views')).json()).toEqual([expect.objectContaining({ name: 'Avenue' })])
  })
  it('deletes zones and views and drops empty streets', async () => {
    const view = (await admin('GET', '/cameras/47/views')).json()[0], zone = (await admin('GET', `/views/${view.id}/zones`)).json()[0]
    expect((await admin('PATCH', `/zones/${zone.id}`, { street: 'Colón' })).json()).toMatchObject({ streetId: 'colon' })
    expect((await admin('DELETE', `/zones/${zone.id}`)).statusCode).toBe(204)
    expect((await get('/api/streets')).json().streets).toEqual([])
    expect((await admin('DELETE', `/views/${view.id}`)).statusCode).toBe(204)
    expect((await admin('GET', '/views/abc/zones')).statusCode).toBe(404)
  })
})
