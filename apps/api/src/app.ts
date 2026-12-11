import cors from '@fastify/cors'
import websocket from '@fastify/websocket'
import Fastify, { type FastifyInstance } from 'fastify'
import { loadSettings, type Settings } from './config.js'
import { ApiContext } from './context.js'
import type { Db } from './db.js'
import { HttpError } from './errors.js'
import { adminRoutes, type FailureLimiter } from './routes/admin.js'
import { publicRoutes } from './routes/public.js'
import { LiveHub, websocketRoutes } from './routes/websocket.js'
import type { FetchLike } from './source.js'

export interface AppOptions {
  settings?: Settings
  fetchClient?: FetchLike
  logger?: boolean | object
  db?: Db
  clock?: () => number
  live?: { pollMs?: number; freshnessMs?: number }
  adminLimiter?: FailureLimiter
}
/** The public API process: read-only streets, images and live updates, plus the token-protected admin area. */
export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const settings = options.settings ?? loadSettings()
  const redact = { paths: ['req.headers.authorization', 'request.headers.authorization', 'headers.authorization'], censor: '[redacted]' }
  const logger = options.logger ? { ...(typeof options.logger === 'object' ? options.logger : {}), redact } : false
  const app = Fastify({ logger, bodyLimit: 64 * 1024 * 1024, trustProxy: 'loopback,uniquelocal' })
  const ctx = await ApiContext.create(settings, { ...(options.fetchClient ? { fetchClient: options.fetchClient } : {}), ...(options.clock ? { clock: options.clock } : {}), ...(options.db ? { db: options.db } : {}) })
  const live = new LiveHub(ctx, options.live)
  app.decorate('ctx', ctx); app.decorate('live', live)
  await app.register(cors, { origin: settings.corsOrigin, methods: ['GET', 'POST', 'PATCH', 'DELETE'], allowedHeaders: ['Content-Type', 'Authorization'] })
  await app.register(websocket)
  app.setErrorHandler((error, _request, reply) => {
    const failure = error as Error & { statusCode?: number; validation?: unknown }
    const status = error instanceof HttpError ? error.statusCode : failure.statusCode ?? 500
    const code = failure.validation ? 422 : status >= 400 && status < 600 ? status : 500
    const detail = failure.validation ? `validation failed: ${failure.message}` : code === 500 ? 'internal error' : failure.message || 'request failed'
    if (code === 500) app.log.error(error)
    void reply.code(code).send({ detail })
  })
  await app.register(publicRoutes)
  await app.register(websocketRoutes)
  if (settings.adminToken) await app.register(adminRoutes, { prefix: '/api/admin', token: settings.adminToken, ...(options.adminLimiter ? { limiter: options.adminLimiter } : {}) })
  app.setNotFoundHandler((request, reply) => { void reply.code(404).send({ detail: `Route ${request.method} ${request.url.split('?')[0]} not found` }) })
  app.addHook('onClose', async () => { live.close(); await ctx.close() })
  return app
}
