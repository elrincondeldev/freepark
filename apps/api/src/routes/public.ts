import { createReadStream, existsSync } from 'node:fs'
import type { FastifyInstance } from 'fastify'
import { CatalogError } from '../catalog.js'
import { HttpError } from '../errors.js'
import { cameraId, numericId } from '../routes-helpers.js'

/** Read-only routes any visitor may call: streets, health, catalogue and the images they reference. */
export async function publicRoutes(app: FastifyInstance): Promise<void> {
  const ctx = app.ctx
  app.get('/api/health', async () => ctx.health())
  app.get('/api/streets', async () => ({ streets: (await ctx.streetIndex()).summaries(), generatedAt: new Date(ctx.now()).toISOString() }))
  app.get<{ Params: { id: string } }>('/api/streets/:id', async (request) => {
    const detail = (await ctx.streetIndex()).detail(request.params.id)
    if (!detail) throw new HttpError(404, 'street not found')
    return detail
  })
  app.get('/api/catalog/cities', async () => Object.values(ctx.catalog.cities))
  app.get<{ Params: { cityId: string } }>('/api/catalog/cities/:cityId/cameras', async (request) => {
    if (request.params.cityId !== 'vigo') throw new HttpError(404, 'city not found')
    try { const listing = await ctx.catalog.listing('vigo'); return { city: ctx.catalog.cities.vigo, cameras: listing.cameras } }
    catch (error) { if (error instanceof CatalogError) throw new HttpError(502, error.message); throw error }
  })
  app.get<{ Params: { id: string; frameFile: string } }>('/api/cameras/:id/frames/:frameFile', async (request, reply) => {
    const id = cameraId(request.params.id), file = request.params.frameFile
    if (!file.endsWith('.jpg')) throw new HttpError(404, 'frame not found')
    const path = await ctx.store.path(id, file.slice(0, -4))
    if (!path) throw new HttpError(404, 'frame not found')
    return reply.type('image/jpeg').header('Cache-Control', 'public, max-age=31536000, immutable').send(createReadStream(path))
  })
  app.get<{ Params: { id: string } }>('/api/views/:id/reference.jpg', async (request, reply) => {
    const view = ctx.repo.getView(numericId(request.params.id, 'view')); if (!view) throw new HttpError(404, 'view not found')
    const path = await ctx.views.referencePath(view.id)
    if (!path || !existsSync(path)) throw new HttpError(404, 'reference image missing')
    return reply.type('image/jpeg').header('Cache-Control', 'public, max-age=60').send(createReadStream(path))
  })
  app.get<{ Params: { file: string } }>('/api/candidates/:file', async (request, reply) => {
    const file = request.params.file; if (!file.endsWith('.jpg')) throw new HttpError(404, 'candidate not found')
    const candidate = ctx.candidates.get(numericId(file.slice(0, -4), 'candidate'))
    if (!candidate?.imagePath) throw new HttpError(404, 'candidate not found')
    const path = ctx.store.exemplarPath(candidate.imagePath)
    if (!existsSync(path)) throw new HttpError(404, 'candidate image missing')
    return reply.type('image/jpeg').header('Cache-Control', 'public, max-age=60').send(createReadStream(path))
  })
}
