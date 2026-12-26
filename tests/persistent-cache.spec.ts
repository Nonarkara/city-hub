import { expect, test } from '@playwright/test'
import { evictOldEntries, persistentCachedFetch } from '../src/lib/persistent-cache'

test('evictOldEntries drops oldest records beyond maxEntries', () => {
  const entries = [
    { key: 'a', storedAt: 100 },
    { key: 'b', storedAt: 400 },
    { key: 'c', storedAt: 200 },
    { key: 'd', storedAt: 300 },
  ]
  expect(evictOldEntries(entries, 2)).toEqual(['c', 'a'])
  expect(evictOldEntries(entries, 4)).toEqual([])
  expect(evictOldEntries(entries, 10)).toEqual([])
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
