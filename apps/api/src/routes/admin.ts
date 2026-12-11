import { createHash, timingSafeEqual } from 'node:crypto'
import { readFile, unlink } from 'node:fs/promises'
import { Type } from '@sinclair/typebox'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Candidate } from '../candidates.js'
import type { ApiContext } from '../context.js'
import { HttpError } from '../errors.js'
import { makeFrameId } from '../frames.js'
import { cleanStreetName, type Point, type Snapshot, type View, type Zone } from '../repository.js'
import { cameraId, numericId } from '../routes-helpers.js'
import { EXPORT_FORMAT, EXPORT_VERSION, validateSnapshot, type PortableSnapshot } from '../snapshot.js'
import { FetchError } from '../source.js'
import { frameUrl } from '../streets.js'

const MAX_FAILURES = 10
const FAILURE_WINDOW_MS = 15 * 60_000
const digest = (value: string) => createHash('sha256').update(value).digest()

/** Per-IP count of failed admin logins in a fixed window. */
export class FailureLimiter {
  private failures = new Map<string, { count: number; resetAt: number }>()
  constructor(private readonly clock: () => number = Date.now) {}
  blocked(ip: string): boolean { const entry = this.current(ip); return !!entry && entry.count >= MAX_FAILURES }
  fail(ip: string): void { const entry = this.current(ip) ?? { count: 0, resetAt: this.clock() + FAILURE_WINDOW_MS }; entry.count++; this.failures.set(ip, entry) }
  private current(ip: string) {
    const entry = this.failures.get(ip); if (!entry) return undefined
    if (entry.resetAt <= this.clock()) { this.failures.delete(ip); return undefined }
    return entry
  }
}

function viewOut(ctx: ApiContext, view: View) {
  const exemplars = ctx.repo.listExemplars(view.id), reference = exemplars.find((e) => e.isReference)
  return { id: view.id, cameraId: view.cameraId, name: view.name, ignored: view.ignored, createdAt: view.createdAt, referenceUrl: reference ? `/api/views/${view.id}/reference.jpg?v=${reference.id}` : null, exemplarCount: exemplars.length, zoneCount: ctx.repo.listZones(view.id).length }
}
const zoneOut = (zone: Zone) => ({ id: zone.id, viewId: zone.viewId, name: zone.name, street: zone.street, streetId: zone.streetId, points: zone.points, bandNear: zone.bandNear, bandFar: zone.bandFar, minGapCars: zone.minGapCars, updatedAt: zone.updatedAt })
const candidateOut = (c: Candidate) => ({ id: c.id, cameraId: c.cameraId, imageUrl: `/api/candidates/${c.id}.jpg?v=${c.sightings}-${Date.parse(c.lastSeen)}`, sightings: c.sightings, firstSeen: c.firstSeen, lastSeen: c.lastSeen })

async function cameraOut(ctx: ApiContext, id: string) {
  const info = (await ctx.cameraInfo()).get(id), status = ctx.results.camera(id), views = ctx.repo.listViews(id)
  return {
    id, name: info?.name ?? `Camera ${id}`, lat: info?.lat ?? null, lon: info?.lon ?? null,
    online: status?.online ?? null, status: status?.status ?? null, reason: status?.reason ?? null, viewId: status?.viewId ?? null,
    lastFrameId: status?.lastFrameId ?? null, lastFrameUrl: status?.lastFrameId ? frameUrl(id, status.lastFrameId) : null,
    lastCapturedAt: status?.lastCapturedAt ?? null, lastMatchedAt: status?.lastMatchedAt ?? null,
    views: views.length, zones: views.reduce((sum, v) => sum + ctx.repo.listZones(v.id).length, 0), candidates: ctx.candidates.counts().get(id) ?? 0,
  }
}
async function probe(ctx: ApiContext, id: string) {
  try {
    const fetched = await ctx.fetcher.fetch(id), frameId = makeFrameId(fetched.capturedEpoch, fetched.data), capturedAt = new Date(fetched.capturedEpoch * 1000).toISOString()
    await ctx.store.save(id, frameId, fetched.data)
    ctx.results.updateCamera(id, { online: true, lastFrameId: frameId, lastCapturedAt: capturedAt })
    return { cameraId: id, frameId, capturedAt, url: frameUrl(id, frameId) }
  } catch (error) { if (error instanceof FetchError) throw new HttpError(502, `camera ${id} could not be reached: ${error.message}`); throw error }
}
async function frameBytes(ctx: ApiContext, id: string, frameId: string): Promise<Buffer> {
  const path = await ctx.store.path(id, frameId); if (!path) throw new HttpError(404, 'frame not found (it may have been pruned)'); return readFile(path)
}
const street = (raw: string) => { try { return cleanStreetName(raw) } catch { throw new HttpError(422, 'street must be 1-80 characters with at least one letter or digit') } }

const name = Type.String({ minLength: 1, maxLength: 80 }), frameId = Type.String({ minLength: 1, maxLength: 64 })
const points = Type.Array(Type.Tuple([Type.Number({ minimum: 0, maximum: 1 }), Type.Number({ minimum: 0, maximum: 1 })]), { minItems: 2, maxItems: 64 })
const band = Type.Number({ exclusiveMinimum: 0, maximum: 0.25 }), gap = Type.Union([Type.Number({ minimum: 0.8, maximum: 5 }), Type.Null()])
interface ZoneBody { name?: string; street?: string; points?: Point[]; bandNear?: number; bandFar?: number; minGapCars?: number | null }

/** `/api/admin/*`: viewpoints, zones, candidates and configuration, behind the `ADMIN_TOKEN` bearer token. */
export async function adminRoutes(app: FastifyInstance, options: { token: string; limiter?: FailureLimiter }): Promise<void> {
  const ctx = app.ctx, expected = digest(options.token), limiter = options.limiter ?? new FailureLimiter()
  app.addHook('preHandler', async (request: FastifyRequest) => {
    if (limiter.blocked(request.ip)) throw new HttpError(429, 'too many failed attempts; try again later')
    const header = request.headers.authorization ?? '', match = /^Bearer\s+(\S+)$/i.exec(header)
    if (!match || !timingSafeEqual(digest(match[1]!), expected)) { limiter.fail(request.ip); throw new HttpError(401, 'admin token required') }
  })
  const viewOr404 = (raw: string) => { const view = ctx.repo.getView(numericId(raw, 'view')); if (!view) throw new HttpError(404, 'view not found'); return view }
  const zoneOr404 = (raw: string) => { const zone = ctx.repo.getZone(numericId(raw, 'zone')); if (!zone) throw new HttpError(404, 'zone not found'); return zone }
  const candidateOr404 = (raw: string) => { const c = ctx.candidates.get(numericId(raw, 'candidate')); if (!c) throw new HttpError(404, 'candidate not found'); return c }

  app.get('/session', async () => ({ ok: true }))
  app.get('/cameras', async () => {
    const ids = new Set([...(await ctx.cameraInfo()).keys(), ...ctx.repo.allViews().map((v) => v.cameraId), ...ctx.results.cameras().map((c) => c.cameraId)])
    const cameras = await Promise.all([...ids].map((id) => cameraOut(ctx, id)))
    return { cameras: cameras.sort((a, b) => a.name.localeCompare(b.name)) }
  })
  app.get<{ Params: { id: string } }>('/cameras/:id', async (request) => cameraOut(ctx, cameraId(request.params.id)))
  app.get<{ Params: { id: string } }>('/cameras/:id/probe', async (request) => probe(ctx, cameraId(request.params.id)))
  app.post<{ Params: { id: string }; Querystring: { fresh?: boolean } }>('/cameras/:id/reanalyze', { schema: { querystring: Type.Object({ fresh: Type.Optional(Type.Boolean()) }) } }, async (request, reply) => {
    const id = cameraId(request.params.id), fresh = request.query.fresh === true
    ctx.results.requestReanalysis(id, fresh)
    return reply.code(202).send({ cameraId: id, queued: true, fresh })
  })

  app.get<{ Params: { id: string } }>('/cameras/:id/views', async (request) => ctx.repo.listViews(cameraId(request.params.id)).map((v) => viewOut(ctx, v)))
  app.post<{ Params: { id: string }; Body: { frameId: string; name: string } }>('/cameras/:id/views', { schema: { body: Type.Object({ frameId, name }) } }, async (request, reply) => {
    const id = cameraId(request.params.id)
    const view = await ctx.views.createView(id, request.body.name.trim(), await frameBytes(ctx, id, request.body.frameId)); ctx.configChanged(id)
    return reply.code(201).send(viewOut(ctx, view))
  })
  app.patch<{ Params: { id: string }; Body: { name?: string; ignored?: boolean } }>('/views/:id', { schema: { body: Type.Object({ name: Type.Optional(name), ignored: Type.Optional(Type.Boolean()) }) } }, async (request) => {
    const view = viewOr404(request.params.id)
    if (request.body.name !== undefined) ctx.repo.renameView(view.id, request.body.name.trim())
    if (request.body.ignored !== undefined) ctx.repo.setIgnored(view.id, request.body.ignored)
    ctx.configChanged(view.cameraId)
    return viewOut(ctx, ctx.repo.getView(view.id)!)
  })
  app.delete<{ Params: { id: string } }>('/views/:id', async (request, reply) => {
    const view = viewOr404(request.params.id); await ctx.views.deleteView(view); ctx.configChanged(view.cameraId); return reply.code(204).send()
  })
  app.post<{ Params: { id: string }; Body: { frameId: string } }>('/views/:id/reference', { schema: { body: Type.Object({ frameId }) } }, async (request) => {
    const view = viewOr404(request.params.id)
    const realigned = await ctx.views.recaptureReference(view, await frameBytes(ctx, view.cameraId, request.body.frameId)); ctx.configChanged(view.cameraId)
    return { ...viewOut(ctx, view), zonesRealigned: realigned }
  })

  app.get<{ Params: { id: string } }>('/views/:id/zones', async (request) => ctx.repo.listZones(viewOr404(request.params.id).id).map(zoneOut))
  app.post<{ Params: { id: string }; Body: Required<Pick<ZoneBody, 'name' | 'street' | 'points' | 'bandNear' | 'bandFar'>> & Pick<ZoneBody, 'minGapCars'> }>('/views/:id/zones', { schema: { body: Type.Object({ name, street: name, points, bandNear: band, bandFar: band, minGapCars: Type.Optional(gap) }) } }, async (request, reply) => {
    const view = viewOr404(request.params.id), body = request.body
    const zone = ctx.repo.createZone(view.id, body.name.trim(), body.points, body.bandNear, body.bandFar, body.minGapCars ?? null, street(body.street)); ctx.configChanged(view.cameraId)
    return reply.code(201).send(zoneOut(zone))
  })
  app.patch<{ Params: { id: string }; Body: ZoneBody }>('/zones/:id', { schema: { body: Type.Object({ name: Type.Optional(name), street: Type.Optional(name), points: Type.Optional(points), bandNear: Type.Optional(band), bandFar: Type.Optional(band), minGapCars: Type.Optional(gap) }) } }, async (request) => {
    const zone = zoneOr404(request.params.id), body = request.body
    const updated = ctx.repo.updateZone(zone.id, {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}), ...(body.street !== undefined ? { street: street(body.street) } : {}),
      ...(body.points !== undefined ? { points: body.points } : {}), ...(body.bandNear !== undefined ? { bandNear: body.bandNear } : {}),
      ...(body.bandFar !== undefined ? { bandFar: body.bandFar } : {}), ...('minGapCars' in body ? { minGapCars: body.minGapCars ?? null } : {}),
    })
    ctx.configChanged(ctx.repo.getView(zone.viewId)?.cameraId); return zoneOut(updated!)
  })
  app.delete<{ Params: { id: string } }>('/zones/:id', async (request, reply) => {
    const zone = zoneOr404(request.params.id); ctx.repo.deleteZone(zone.id); ctx.configChanged(ctx.repo.getView(zone.viewId)?.cameraId); return reply.code(204).send()
  })

  app.get<{ Params: { id: string } }>('/cameras/:id/candidates', async (request) => ({ candidates: ctx.candidates.list(cameraId(request.params.id)).map(candidateOut) }))
  const fromCandidate = async (raw: string, viewName: string, ignored: boolean) => {
    const candidate = candidateOr404(raw), jpeg = await ctx.candidates.read(candidate).catch(() => { throw new HttpError(404, 'candidate image missing') })
    let view = await ctx.views.createView(candidate.cameraId, viewName, jpeg)
    if (ignored) view = ctx.repo.setIgnored(view.id, true)!
    await ctx.candidates.remove(candidate.id); ctx.configChanged(candidate.cameraId)
    return viewOut(ctx, view)
  }
  app.post<{ Params: { id: string }; Body: { name: string } }>('/candidates/:id/promote', { schema: { body: Type.Object({ name }) } }, async (request, reply) => reply.code(201).send(await fromCandidate(request.params.id, request.body.name.trim(), false)))
  app.post<{ Params: { id: string }; Body: { name?: string } | undefined }>('/candidates/:id/ignore', async (request, reply) => {
    const body = request.body && typeof request.body === 'object' ? request.body : {}
    const label = typeof body.name === 'string' && body.name.trim() && body.name.length <= 80 ? body.name.trim() : `Ignored direction ${request.params.id}`
    return reply.code(201).send(await fromCandidate(request.params.id, label, true))
  })
  app.delete<{ Params: { id: string } }>('/candidates/:id', async (request, reply) => { await ctx.candidates.remove(candidateOr404(request.params.id).id); return reply.code(204).send() })

  app.get<{ Querystring: { q?: string } }>('/streets/suggest', { schema: { querystring: Type.Object({ q: Type.Optional(Type.String({ maxLength: 80 })) }) } }, async (request) => ({ streets: ctx.repo.suggestStreets(request.query.q ?? '') }))
  app.get('/usage', async () => ctx.budget.usage())

  app.get('/export', async (_request, reply) => {
    const snapshot = ctx.repo.export(), exemplars: PortableSnapshot['exemplars'] = []
    for (const { frame_path: path, ...exemplar } of snapshot.exemplars) {
      try { exemplars.push({ ...exemplar, image: (await ctx.store.readExemplar(path)).toString('base64') }) } catch { throw new HttpError(500, 'reference image missing') }
    }
    const body: PortableSnapshot = { format: EXPORT_FORMAT, version: EXPORT_VERSION, ...snapshot, exemplars }
    return reply.header('Content-Disposition', `attachment; filename="freepark-config-${new Date(ctx.now()).toISOString().slice(0, 10)}.json"`).send(body)
  })
  app.post('/import', async (request) => {
    const oldPaths = ctx.repo.allExemplarPaths(), newPaths = new Set<string>()
    let data: Snapshot
    try {
      const validated = await validateSnapshot(request.body); data = validated.snapshot
      for (let i = 0; i < data.exemplars.length; i++) { const relative = await ctx.store.saveExemplar(data.exemplars[i]!.view_id, validated.images[i]!); data.exemplars[i]!.frame_path = relative; newPaths.add(relative) }
      ctx.repo.restore(data)
    } catch (error) {
      await Promise.all([...newPaths].map((p) => unlink(ctx.store.exemplarPath(p)).catch(() => {})))
      throw new HttpError(400, `invalid snapshot: ${(error as Error).message}`)
    }
    for (const old of oldPaths) if (!newPaths.has(old)) await unlink(ctx.store.exemplarPath(old)).catch(() => {})
    ctx.configChanged()
    return { views: data.views.length, zones: data.zones.length }
  })
}
