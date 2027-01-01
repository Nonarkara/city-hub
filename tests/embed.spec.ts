import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { embedCode, embedUrl, isEmbed, parseEmbed, parseLinks } from '../src/lib/embed'

test('an embed needs a real point, and sun needs the clock', () => {
  expect(parseEmbed('?name=Kranj')).toBeNull()
  for (const at of ['', '46.2', '46.2,', '91,14', '46,181', 'a,b', '1,2,3']) expect(parseEmbed(`?at=${at}`)).toBeNull()
  const kranj = parseEmbed('?at=46.2389,14.3556&name=Kranj&view=shade&over=syntax&3d=1')!
  expect(kranj.city).toMatchObject({ name: 'Kranj', center: [14.3556, 46.2389], timezone: '' })
  expect(kranj.view).toMatchObject({ ground: null, over: 'syntax', is3d: true })
  expect(parseEmbed('?at=46.2389,14.3556&tz=Europe/Ljubljana&view=shade')!.view.ground).toBe('shade')
  expect(parseEmbed('?at=46,14&tz=Nowhere/City')!.city.timezone).toBe('')
})

test('up to four cities stand side by side, each with its own name and clock', () => {
  const two = parseEmbed('?at=18.78695,98.98657&name=Chiang%20Mai&tz=Asia/Bangkok&at=-6.194979,106.823073&name=Jakarta&tz=Asia/Jakarta&view=shade')!
  expect(two.cities.map((c) => [c.id, c.name, c.center, c.timezone])).toEqual([['embed', 'Chiang Mai', [98.98657, 18.78695], 'Asia/Bangkok'], ['embed-2', 'Jakarta', [106.823073, -6.194979], 'Asia/Jakarta']])
  expect(two.city).toEqual(two.cities[0])
  expect(two.view.ground).toBe('shade')
  // Sun needs every city's clock, a bad second point is left out, an imagined street belongs to one city.
  expect(parseEmbed('?at=18,98&tz=Asia/Bangkok&at=-6,106&view=shade')!.view.ground).toBeNull()
  expect(parseEmbed('?at=18,98&at=nowhere')!.cities).toHaveLength(1)
  expect(parseEmbed('?at=18,98&at=19,98&link=')!.links).toBeNull()
  // One name for two cities would name the wrong one: neither gets it.
  expect(parseEmbed('?at=18,98&at=-6,106&name=Jakarta&tz=Asia/Jakarta')!.cities.map((c) => [c.name, c.timezone])).toEqual([['18.000, 98.000', ''], ['-6.000, 106.000', '']])
  expect(parseEmbed(`?${Array(6).fill('at=18,98').join('&')}`)!.cities).toHaveLength(4)
})

test('only /embed may be framed, and it differs in nothing else', () => {
  expect([isEmbed('/embed'), isEmbed('/embed.html'), isEmbed('/'), isEmbed('/embedded')]).toEqual([true, true, false, false])
  const blocks = readFileSync('public/_headers', 'utf8').split(/\n(?=\/)/)
  const csp = (path: string) => blocks.find((b) => b.startsWith(`${path}\n`))!.match(/^ {2}Content-Security-Policy: (.*)$/m)![1]
  expect(csp('/embed')).toBe(csp('/*').replace("frame-ancestors 'none'", 'frame-ancestors *'))
  expect(blocks.filter((b) => b.includes('frame-ancestors *'))).toHaveLength(1)
})

test('the copied code opens the same city with the same layers', () => {
  const code = embedCode({ name: `San "José" 'O'Brien' & Co`, center: [-84.08, 9.93], timezone: 'America/Costa_Rica' }, { ground: 'figure', over: 'image', is3d: true, flow: 'through', min: 10, hour: 15, el: 'nodes' })
  expect(code).not.toContain('title="San "')
  expect(code).toContain('&#39;')
  expect(code).toContain('referrerpolicy="strict-origin-when-cross-origin"')
  const back = parseEmbed(new URL(/src="([^"]+)"/.exec(code)![1]).search)!
  expect(back.city).toMatchObject({ name: `San "José" 'O'Brien' & Co`, center: [-84.08, 9.93], timezone: 'America/Costa_Rica' })
  expect(back.view).toMatchObject({ ground: 'figure', over: 'image', is3d: true, el: 'nodes' })
  const set = (more: object) => parseEmbed(new URL(/src="([^"]+)"/.exec(embedCode({ name: 'K', center: [14, 46], timezone: 'Europe/Ljubljana' }, { ground: null, over: null, is3d: false, flow: 'to', min: 4, hour: 9, el: null, ...more }))![1]).search)!.view
  expect(set({ over: 'move', ground: 'shade' })).toMatchObject({ min: 4, hour: 9 })
  expect(set({ over: 'syntax' })).toMatchObject({ flow: 'to' })
  const plain = { ground: null, over: null, is3d: false, flow: 'to', min: 4, hour: 9, el: null }
  const at = { name: 'K', center: [14, 46] as [number, number], timezone: '' }
  expect(embedCode(at, { ...plain, lang: 'th' })).toContain('/embed?at=46%2C14&name=K&lang=th"')
  expect(embedCode(at, { ...plain, lang: 'en' })).toContain('/embed?at=46%2C14&name=K"')
})

test('an imagined link travels in the address, and a bad one is dropped', () => {
  const at = { name: 'Kranj', center: [14.3555, 46.23896] as [number, number], timezone: '' }
  const links = [[[14.35408, 46.23638], [14.35328, 46.23547]]] as Array<[[number, number], [number, number]]>
  const url = new URL(embedUrl(at, { ground: 'figure', over: 'move', is3d: false, flow: 'to', min: 10, hour: 15, el: null, sat: false, links }))
  const back = parseEmbed(url.search)!
  expect(back.links).toEqual(links)
  expect(back.sat).toBe(false)
  expect(back.view.over).toBe('move')
  expect(parseEmbed('?at=46,14')).toMatchObject({ links: null, sat: true })
  expect(parseEmbed('?at=46,14&link=')!.links).toEqual([])
  for (const bad of ['1,2,3', 'a,b,c,d', '46,14,47,14', '46,14,46,14', '46,14,46.001']) expect(parseLinks(bad)).toEqual([])
  expect(parseLinks(Array(9).fill('46,14,46.001,14').join(';'))).toHaveLength(5)
  // Without satellite there is always another ground.
  expect(parseEmbed('?at=46,14&sat=0')!.view.ground).toBe('figure')
})
