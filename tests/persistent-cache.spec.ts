import { expect, test } from '@playwright/test'
import { evictOldEntries, persistentCachedFetch } from '../src/lib/persistent-cache'

test('evictOldEntries drops the oldest keys beyond maxEntries', () => {
  expect(evictOldEntries(['a', 'c', 'd', 'b'], 2)).toEqual(['a', 'c'])
  expect(evictOldEntries(['a', 'c'], 2)).toEqual([])
  expect(evictOldEntries(['a'], 0)).toEqual(['a'])
})

test('persistentCachedFetch degrades gracefully without indexedDB and caches in memory', async () => {
  let calls = 0
  const key = `test/persistent/${Date.now()}`
  const fetcher = async () => {
    calls++
    return { count: calls }
  }
  const first = await persistentCachedFetch(key, fetcher, 60_000)
  const second = await persistentCachedFetch(key, fetcher, 60_000)
  expect(first).toEqual({ count: 1 })
  expect(second).toEqual({ count: 1 })
  expect(calls).toBe(1)
})
