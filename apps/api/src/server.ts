import 'dotenv/config'
import { buildApp } from './app.js'
import { loadSettings } from './config.js'

const settings = loadSettings(), app = await buildApp({ settings, logger: true })
try { await app.listen({ port: settings.apiPort, host: settings.host }) }
catch (error) { app.log.error(error); process.exit(1) }
const shutdown = async () => { await app.close(); process.exit(0) }
process.on('SIGINT', () => { void shutdown() }); process.on('SIGTERM', () => { void shutdown() })
