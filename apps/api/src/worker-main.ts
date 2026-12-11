import 'dotenv/config'
import { loadSettings } from './config.js'
import { startWorker } from './worker.js'

const settings = loadSettings()
const worker = await startWorker(settings, { log: (message) => console.log(`[worker] ${message}`) })
const shutdown = async () => { await worker.stop(); process.exit(0) }
process.on('SIGINT', () => { void shutdown() }); process.on('SIGTERM', () => { void shutdown() })
