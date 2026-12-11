import { mkdirSync } from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'

export type Db = Database.Database
/** The shared database file inside `DATA_DIR`. */
export const databasePath = (dataDir: string) => path.join(dataDir, 'freepark.db')

/** Numbered schema migrations; each runs once, in order, inside a transaction. */
const MIGRATIONS: string[] = [
  `CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE streets (id TEXT PRIMARY KEY, name TEXT NOT NULL);
   CREATE TABLE views (id INTEGER PRIMARY KEY, camera_id TEXT NOT NULL, name TEXT NOT NULL, ignored INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
   CREATE INDEX views_camera ON views(camera_id);
   CREATE TABLE exemplars (id INTEGER PRIMARY KEY, view_id INTEGER NOT NULL REFERENCES views(id) ON DELETE CASCADE, frame_path TEXT NOT NULL, is_reference INTEGER NOT NULL, brightness REAL NOT NULL, ref_homography TEXT);
   CREATE TABLE zones (id INTEGER PRIMARY KEY, view_id INTEGER NOT NULL REFERENCES views(id) ON DELETE CASCADE, street_id TEXT NOT NULL REFERENCES streets(id), name TEXT NOT NULL, points TEXT NOT NULL, band_near REAL NOT NULL, band_far REAL NOT NULL, min_gap_cars REAL, updated_at TEXT NOT NULL);
   CREATE TABLE length_samples (zone_id INTEGER PRIMARY KEY REFERENCES zones(id) ON DELETE CASCADE, samples TEXT NOT NULL);
   CREATE TABLE zone_results (zone_id INTEGER PRIMARY KEY REFERENCES zones(id) ON DELETE CASCADE, camera_id TEXT NOT NULL, view_id INTEGER NOT NULL, frame_id TEXT NOT NULL, captured_at TEXT NOT NULL, analysed_at TEXT NOT NULL, spaces INTEGER NOT NULL, available TEXT NOT NULL, occupied TEXT NOT NULL, seq INTEGER NOT NULL);
   CREATE TABLE camera_status (camera_id TEXT PRIMARY KEY, online INTEGER, status TEXT, reason TEXT, view_id INTEGER, last_frame_id TEXT, last_captured_at TEXT, last_matched_at TEXT, updated_at TEXT NOT NULL);
   CREATE TABLE candidates (id INTEGER PRIMARY KEY, camera_id TEXT NOT NULL, image_path TEXT NOT NULL, sightings INTEGER NOT NULL, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL);
   CREATE INDEX candidates_camera ON candidates(camera_id);
   CREATE TABLE detections (id INTEGER PRIMARY KEY, camera_id TEXT NOT NULL, at INTEGER NOT NULL);
   CREATE INDEX detections_at ON detections(at);
   CREATE TABLE requests (id INTEGER PRIMARY KEY, camera_id TEXT NOT NULL, fresh INTEGER NOT NULL, created_at TEXT NOT NULL);`,
]

export const SCHEMA_VERSION = MIGRATIONS.length

/** Opens (creating if needed) a database file, or an in-memory one for `:memory:`. */
export function openDatabase(file = ':memory:'): Db {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true })
  const db = new Database(file)
  if (file !== ':memory:') db.pragma('journal_mode = WAL')
  db.pragma('busy_timeout = 5000')
  db.pragma('foreign_keys = ON')
  db.pragma('synchronous = NORMAL')
  migrate(db)
  return db
}

function migrate(db: Db): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY)')
  const applied = new Set((db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[]).map((r) => r.version))
  MIGRATIONS.forEach((sql, index) => {
    const version = index + 1
    if (applied.has(version)) return
    db.transaction(() => {
      // Another process may have migrated between the read above and this transaction.
      if (db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').get(version)) return
      db.exec(sql)
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version)
      db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(version))
    }).immediate()
  })
}

export function getMeta(db: Db, key: string): string | null {
  return (db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null
}
export function setMeta(db: Db, key: string, value: string): void {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
}
/** Atomically increments a numeric meta counter and returns the new value. */
export function bumpMeta(db: Db, key: string): number {
  return db.transaction(() => {
    const next = Number(getMeta(db, key) ?? 0) + 1
    setMeta(db, key, String(next))
    return next
  }).immediate()
}
