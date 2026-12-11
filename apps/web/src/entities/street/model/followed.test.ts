import { createFollowedStore, FOLLOWED_STORAGE_KEY } from './followed'

beforeEach(() => localStorage.clear())

test('followed streets survive a reload; sound is off by default', async () => {
  const first = createFollowedStore(() => localStorage)
  expect(first.getState().sound).toBe(false)
  expect(first.getState().toggle('gran-via')).toBe('followed')
  first.getState().setSound(true)
  expect(localStorage.getItem(FOLLOWED_STORAGE_KEY)).toContain('gran-via')

  const reloaded = createFollowedStore(() => localStorage)
  await reloaded.persist.rehydrate()
  expect(reloaded.getState().ids).toEqual(['gran-via'])
  expect(reloaded.getState().sound).toBe(true)
  expect(reloaded.getState().toggle('gran-via')).toBe('unfollowed')
  expect(reloaded.getState().ids).toEqual([])
})

test('streets that no longer exist are dropped silently', () => {
  const store = createFollowedStore(() => localStorage)
  store.getState().toggle('gran-via')
  store.getState().toggle('old-street')
  store.getState().prune(['gran-via', 'urzaiz'])
  expect(store.getState().ids).toEqual(['gran-via'])
})
