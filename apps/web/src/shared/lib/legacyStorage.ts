/**
 * Data written by the browser-based version: watchlist, saved searches, zones snapshot,
 * client id and the viewer's Replicate key. The public service keeps none of it.
 */
export const LEGACY_LOCAL_KEYS = [
  'parking-vision:v1',
  'parking-vision:replicate-key:v1',
  'parking-vision:camera-finder',
  'parking-vision-client-id',
  'parking-vision-state-v1',
]
export const LEGACY_DB_NAME = 'parking-vision-images'
const DONE_KEY = 'freepark:legacy-cleared:v1'

/** Removes legacy browser data once per browser. Returns true when it ran. */
export function clearLegacyBrowserData(
  storage: Storage | undefined = globalThis.localStorage,
  idb: IDBFactory | undefined = globalThis.indexedDB,
): boolean {
  try {
    if (!storage || storage.getItem(DONE_KEY)) return false
    for (const key of LEGACY_LOCAL_KEYS) storage.removeItem(key)
    try {
      idb?.deleteDatabase(LEGACY_DB_NAME)
    } catch {
      /* IndexedDB unavailable */
    }
    storage.setItem(DONE_KEY, '1')
    return true
  } catch {
    return false
  }
}
