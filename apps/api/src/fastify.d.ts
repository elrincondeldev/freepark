import 'fastify'
import type { ApiContext } from './context.js'
import type { LiveHub } from './routes/websocket.js'
declare module 'fastify' { interface FastifyInstance { ctx: ApiContext; live: LiveHub } }
