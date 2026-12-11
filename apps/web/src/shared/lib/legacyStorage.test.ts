import { clearLegacyBrowserData, LEGACY_DB_NAME, LEGACY_LOCAL_KEYS } from './legacyStorage'

beforeEach(() => localStorage.clear())

test('removes the old watchlist, zones, alerts, Replicate key and image database once', () => {
  for (const key of LEGACY_LOCAL_KEYS) localStorage.setItem(key, 'old')
  localStorage.setItem('parking-vision:replicate-key:v1', '{"state":{"key":"r8_secret"}}')
  localStorage.setItem('freepark:followed-streets:v1', 'keep me')
  const idb = { deleteDatabase: vi.fn() } as unknown as IDBFactory

  expect(clearLegacyBrowserData(localStorage, idb)).toBe(true)
  for (const key of LEGACY_LOCAL_KEYS) expect(localStorage.getItem(key)).toBeNull()
  expect(localStorage.getItem('freepark:followed-streets:v1')).toBe('keep me')
  expect(idb.deleteDatabase).toHaveBeenCalledWith(LEGACY_DB_NAME)

  // Second load: nothing to do.
  expect(clearLegacyBrowserData(localStorage, idb)).toBe(false)
  expect(idb.deleteDatabase).toHaveBeenCalledTimes(1)
})

test('blocked storage does not break the app', () => {
  const blocked = {
    getItem: () => {
      throw new Error('blocked')
    },
  } as unknown as Storage
  expect(clearLegacyBrowserData(blocked, undefined)).toBe(false)
})
