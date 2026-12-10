import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  type CachesLike,
  clearUserData,
  GUIDANCE_CACHE_KEY,
  LEGACY_FUNCTIONS_CACHE,
  migrateStorageKeys,
  rememberedZone,
  SCHEDULE_CACHE,
  type StorageLike,
  scheduleCacheKey,
  syncUserData,
  USER_ID_KEY,
  zoneKey,
  zoneRefusedKey,
} from './userData.ts'

function fakeStorage(
  initial: Record<string, string> = {},
): StorageLike & { dump(): Record<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    get length() {
      return data.size
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    dump: () => Object.fromEntries(data),
  }
}

function fakeCaches(): CachesLike & { deleted: string[] } {
  const deleted: string[] = []
  return {
    deleted,
    delete: async (name) => {
      deleted.push(name)
      return true
    },
  }
}

const progress = {
  spotter_schedule_cache: '{"title":"Workout 27"}',
  spotter_timer_started_at: '123',
  workout_27: '{"0-1":true}',
  'sb-abc-auth-token': '{"access_token":"x"}',
}

test('clearUserData removes every key and the plan cache', async () => {
  const storage = fakeStorage(progress)
  const caches = fakeCaches()
  await clearUserData({ storage, caches })
  assert.deepEqual(storage.dump(), {})
  assert.deepEqual(caches.deleted, [SCHEDULE_CACHE, LEGACY_FUNCTIONS_CACHE])
})

test('sign-out and a change of person remove the cached how-to text', async () => {
  const stored = { ...progress, [GUIDANCE_CACHE_KEY]: '{"schema":2,"version":"v1","items":{}}' }
  const signedOut = fakeStorage(stored)
  await clearUserData({ storage: signedOut })
  assert.equal(signedOut.getItem(GUIDANCE_CACHE_KEY), null)
  const changed = fakeStorage({ ...stored, [USER_ID_KEY]: 'user-1' })
  await syncUserData({ storage: changed, userId: 'user-2' })
  assert.equal(changed.getItem(GUIDANCE_CACHE_KEY), null)
})

test('clearUserData can keep the keys under a prefix', async () => {
  const storage = fakeStorage(progress)
  await clearUserData({ storage, keepPrefix: 'sb-' })
  assert.deepEqual(storage.dump(), { 'sb-abc-auth-token': '{"access_token":"x"}' })
})

test('clearUserData works without a cache API and when deleting from it fails', async () => {
  await clearUserData({ storage: fakeStorage(progress) })
  const failing: CachesLike = { delete: async () => Promise.reject(new Error('no cache')) }
  const storage = fakeStorage(progress)
  await clearUserData({ storage, caches: failing })
  assert.deepEqual(storage.dump(), {})
})

test('the same person signing in again keeps their data', async () => {
  const cached = '{"title":"Workout 27"}'
  const storage = fakeStorage({
    ...progress,
    [USER_ID_KEY]: 'user-1',
    [scheduleCacheKey('user-1')]: cached,
  })
  const caches = fakeCaches()
  assert.equal(await syncUserData({ storage, caches, userId: 'user-1' }), false)
  assert.equal(storage.getItem('workout_27'), '{"0-1":true}')
  assert.equal(storage.getItem(scheduleCacheKey('user-1')), cached)
  assert.deepEqual(caches.deleted, [])
})

test("a different person clears the previous one's data but keeps their own session", async () => {
  const storage = fakeStorage({ ...progress, [USER_ID_KEY]: 'user-1' })
  const caches = fakeCaches()
  assert.equal(await syncUserData({ storage, caches, userId: 'user-2' }), true)
  assert.deepEqual(storage.dump(), {
    'sb-abc-auth-token': '{"access_token":"x"}',
    [USER_ID_KEY]: 'user-2',
  })
  assert.deepEqual(caches.deleted, [SCHEDULE_CACHE, LEGACY_FUNCTIONS_CACHE])
})

test('data with no recorded owner is cleared on first sight and the owner is recorded', async () => {
  const storage = fakeStorage(progress)
  assert.equal(await syncUserData({ storage, userId: 'user-1' }), true)
  assert.equal(storage.getItem('workout_27'), null)
  assert.equal(storage.getItem(USER_ID_KEY), 'user-1')
  assert.equal(
    await syncUserData({ storage, userId: 'user-1' }),
    false,
    'a second sync changes nothing',
  )
})

test('a first sign-in with nothing stored records the owner and does not ask for a reload', async () => {
  const storage = fakeStorage({ 'sb-abc-auth-token': '{"access_token":"x"}' })
  assert.equal(await syncUserData({ storage, userId: 'user-1' }), false)
  assert.equal(storage.getItem(USER_ID_KEY), 'user-1')
  assert.equal(storage.getItem('sb-abc-auth-token'), '{"access_token":"x"}')
})

test('a different person with nothing but the owner marker stored does not ask for a reload either', async () => {
  const storage = fakeStorage({ [USER_ID_KEY]: 'user-1' })
  assert.equal(await syncUserData({ storage, userId: 'user-2' }), false)
  assert.equal(storage.getItem(USER_ID_KEY), 'user-2')
})

test('clearUserData reports how many keys it removed', async () => {
  assert.equal(await clearUserData({ storage: fakeStorage(progress) }), 4)
  assert.equal(
    await clearUserData({
      storage: fakeStorage({ ...progress, [USER_ID_KEY]: 'u' }),
      keepPrefix: 'sb-',
    }),
    3,
  )
})

test("the schedule cache has one key per person, and a different person's sign-in removes the previous one", async () => {
  assert.notEqual(scheduleCacheKey('user-1'), scheduleCacheKey('user-2'))
  const storage = fakeStorage({
    [USER_ID_KEY]: 'user-1',
    [scheduleCacheKey('user-1')]: '{"title":"Workout 27"}',
    'sb-abc-auth-token': '{"access_token":"x"}',
  })
  assert.equal(await syncUserData({ storage, userId: 'user-2' }), true)
  assert.equal(
    storage.getItem(scheduleCacheKey('user-1')),
    null,
    'the first person’s schedule is gone',
  )
  assert.equal(storage.getItem('sb-abc-auth-token'), '{"access_token":"x"}')
})

test('signing out removes the schedule cache of the person who signed out', async () => {
  const storage = fakeStorage({
    [scheduleCacheKey('user-1')]: '{"title":"Workout 27"}',
    [USER_ID_KEY]: 'user-1',
    'sb-abc-auth-token': '{"access_token":"x"}',
  })
  await clearUserData({ storage })
  assert.deepEqual(storage.dump(), {})
})

test('the time zone is remembered per person: another person signing in on the device does not inherit it, and sign-out and a change of person clear every such key', async () => {
  const storage = fakeStorage({
    [USER_ID_KEY]: 'ana',
    [zoneKey('ana')]: '"Europe/Lisbon"',
    [zoneRefusedKey('ana')]: '"Mars/Olympus"',
    'sb-x-auth-token': 'session',
  })
  assert.equal(rememberedZone(storage), 'Europe/Lisbon')
  assert.equal(await syncUserData({ storage, userId: 'bia' }), true)
  assert.deepEqual(storage.dump(), { [USER_ID_KEY]: 'bia', 'sb-x-auth-token': 'session' })
  assert.equal(rememberedZone(storage), null, 'nothing remembered for bia')
  storage.setItem(zoneKey('bia'), '"Asia/Tokyo"')
  assert.equal(rememberedZone(storage), 'Asia/Tokyo')
  await clearUserData({ storage })
  assert.deepEqual(storage.dump(), {})
})

test('a device holding the keys of earlier builds keeps every value under the new names, the same person stays the owner, and only the old owner marker is left', async () => {
  const active = '{"day":0,"startedAt":1,"clientId":"c1"}'
  const storage = fakeStorage({
    cebola_user_id: 'ana',
    'cebola_schedule_cache:ana': '{"title":"Block 3"}',
    'cebola_timezone:ana': '"Europe/Lisbon"',
    cebola_guidance_cache: '{"schema":2}',
    cebola_blocks_seen: '["Block 3"]',
    cebola_timer_started_at: '123',
    'cebola_onboarding_draft:ana': '{"step":2}',
    // A key the new build already wrote wins over the old one.
    cebola_changes_seen: '["old"]',
    spotter_changes_seen: '["new"]',
    // Not prefixed: the workout in progress and the session stay as they are.
    'block_3::active': active,
    'sb-x-auth-token': 'session',
  })
  migrateStorageKeys(storage)
  assert.deepEqual(storage.dump(), {
    // Kept so an earlier build in another window, or a rollback, still finds its owner and clears nothing.
    cebola_user_id: 'ana',
    [USER_ID_KEY]: 'ana',
    [scheduleCacheKey('ana')]: '{"title":"Block 3"}',
    [zoneKey('ana')]: '"Europe/Lisbon"',
    [GUIDANCE_CACHE_KEY]: '{"schema":2}',
    spotter_blocks_seen: '["Block 3"]',
    spotter_timer_started_at: '123',
    'spotter_onboarding_draft:ana': '{"step":2}',
    spotter_changes_seen: '["new"]',
    'block_3::active': active,
    'sb-x-auth-token': 'session',
  })
  // The owner marker moved with the rest, so the next session load clears nothing.
  assert.equal(await syncUserData({ storage, userId: 'ana' }), false)
  assert.equal(storage.getItem('block_3::active'), active)
})

test('a remembered value that is not a zone, or not JSON, reads as none', () => {
  assert.equal(
    rememberedZone(fakeStorage({ [USER_ID_KEY]: 'a', [zoneKey('a')]: '"Mars/Olympus"' })),
    null,
  )
  assert.equal(
    rememberedZone(fakeStorage({ [USER_ID_KEY]: 'a', [zoneKey('a')]: 'not json' })),
    null,
  )
  assert.equal(
    rememberedZone(fakeStorage({ [zoneKey('a')]: '"Asia/Tokyo"' })),
    null,
    'no owner marker',
  )
})
