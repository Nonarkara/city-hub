import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { embedCode, isEmbed, parseEmbed } from '../src/lib/embed'

test('an embed needs a real point, and sun needs the clock', () => {
  expect(parseEmbed('?name=Kranj')).toBeNull()
  for (const at of ['', '46.2', '46.2,', '91,14', '46,181', 'a,b', '1,2,3']) expect(parseEmbed(`?at=${at}`)).toBeNull()
  const kranj = parseEmbed('?at=46.2389,14.3556&name=Kranj&view=shade&over=syntax&3d=1')!
  expect(kranj.city).toMatchObject({ name: 'Kranj', center: [14.3556, 46.2389], timezone: '' })
  expect(kranj.view).toMatchObject({ ground: null, over: 'syntax', is3d: true })
  expect(parseEmbed('?at=46.2389,14.3556&tz=Europe/Ljubljana&view=shade')!.view.ground).toBe('shade')
  expect(parseEmbed('?at=46,14&tz=Nowhere/City')!.city.timezone).toBe('')
})

test('only /embed may be framed, and it differs in nothing else', () => {
  expect([isEmbed('/embed'), isEmbed('/embed.html'), isEmbed('/'), isEmbed('/embedded')]).toEqual([true, true, false, false])
  const blocks = readFileSync('public/_headers', 'utf8').split(/\n(?=\/)/)
  const csp = (path: string) => blocks.find((b) => b.startsWith(`${path}\n`))!.match(/^ {2}Content-Security-Policy: (.*)$/m)![1]
  expect(csp('/embed')).toBe(csp('/*').replace("frame-ancestors 'none'", 'frame-ancestors *'))
  expect(blocks.filter((b) => b.includes('frame-ancestors *'))).toHaveLength(1)
})

test('the copied code opens the same city with the same layers', () => {
  const code = embedCode({ name: 'San "José" & Co', center: [-84.08, 9.93], timezone: 'America/Costa_Rica' }, { ground: 'figure', over: 'image', is3d: true, flow: 'through', min: 10, hour: 15, el: 'nodes' })
  expect(code).not.toContain('title="San "')
  const back = parseEmbed(new URL(/src="([^"]+)"/.exec(code)![1]).search)!
  expect(back.city).toMatchObject({ name: 'San "José" & Co', center: [-84.08, 9.93], timezone: 'America/Costa_Rica' })
  expect(back.view).toMatchObject({ ground: 'figure', over: 'image', is3d: true, el: 'nodes' })
  const set = (more: object) => parseEmbed(new URL(/src="([^"]+)"/.exec(embedCode({ name: 'K', center: [14, 46], timezone: 'Europe/Ljubljana' }, { ground: null, over: null, is3d: false, flow: 'to', min: 4, hour: 9, el: null, ...more }))![1]).search)!.view
  expect(set({ over: 'move', ground: 'shade' })).toMatchObject({ min: 4, hour: 9 })
  expect(set({ over: 'syntax' })).toMatchObject({ flow: 'to' })
  const plain = { ground: null, over: null, is3d: false, flow: 'to', min: 4, hour: 9, el: null }
  const at = { name: 'K', center: [14, 46] as [number, number], timezone: '' }
  expect(embedCode(at, { ...plain, lang: 'th' })).toContain('/embed?at=46%2C14&name=K&lang=th"')
  expect(embedCode(at, { ...plain, lang: 'en' })).toContain('/embed?at=46%2C14&name=K"')
})
