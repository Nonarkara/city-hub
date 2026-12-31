import { expect, test } from '@playwright/test'
import { openMeteoAt } from '../src/lib/open-meteo'

test('places asked together go in one request, and a refusal is not asked again', async () => {
  const real = globalThis.fetch, urls: URL[] = []
  let answer = (_: URL) => new Response('')
  globalThis.fetch = async (u) => { const url = new URL(String(u)); urls.push(url); return answer(url) }
  try {
    const at = (host: string, lat: number) => openMeteoAt(`https://${host}/v1/x?current=t`, lat, 10, 'UTC')
    answer = (u) => Response.json(u.searchParams.get('latitude')!.split(',').map((lat) => ({ lat })))
    expect(await Promise.all([at('a.test', 1), at('a.test', 2), at('a.test', 3)])).toEqual([{ lat: '1' }, { lat: '2' }, { lat: '3' }])
    expect(urls.length).toBe(1)

    // One city's weather must never be shown as another's.
    answer = () => Response.json([{ lat: '1' }])
    expect((await Promise.allSettled([at('a.test', 1), at('a.test', 2)])).map((r) => r.status)).toEqual(['rejected', 'rejected'])

    urls.length = 0
    answer = () => new Response('Daily API request limit exceeded', { status: 429 })
    await expect(at('b.test', 1)).rejects.toThrow('429')
    await expect(at('b.test', 1)).rejects.toThrow('resting')
    expect(urls.length).toBe(1)

    // A limit counted by the minute is over in a minute; the others are not.
    answer = () => new Response('Minutely API request limit exceeded', { status: 429 })
    await expect(at('c.test', 1)).rejects.toThrow('429')
    const clock = Date.now
    try {
      Date.now = () => clock() + 61_000
      answer = () => Response.json({ lat: '1' })
      expect(await at('c.test', 1)).toEqual({ lat: '1' })
      await expect(at('b.test', 1)).rejects.toThrow('resting')
    } finally { Date.now = clock }

    urls.length = 0
    answer = (u) => Response.json(u.searchParams.get('latitude')!.split(',').map((lat) => ({ lat })))
    const many = await Promise.all(Array.from({ length: 60 }, (_, i) => at('d.test', i)))
    expect([urls.length, many[59]]).toEqual([2, { lat: '59' }])
  } finally { globalThis.fetch = real }
})
