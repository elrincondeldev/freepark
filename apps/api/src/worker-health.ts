import 'dotenv/config'
import { loadSettings } from './config.js'
import { databasePath, openDatabase } from './db.js'
import { ResultStore } from './results.js'

/** Docker health check for the worker: exits 0 when its heartbeat is recent. */
const settings = loadSettings(), db = openDatabase(databasePath(settings.dataDir))
const at = new ResultStore(db).heartbeat().at
db.close()
process.exit(at !== null && Date.now() - at < settings.workerHeartbeatMaxAgeSeconds * 1000 ? 0 : 1)
