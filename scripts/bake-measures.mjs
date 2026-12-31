/**
 * Bake the nine measures for every city in the registry.
 *
 * Why a browser: the measurers are the app's own (`src/data/city-form.ts`,
 * `city-walk.ts`, `city-syntax.ts`), and they are the only thing allowed to
 * produce these numbers. Running them in Node would mean a second
 * implementation, and a baked figure could then disagree with the live one.
 * So this drives the real code, in a real browser, against the real sources.
 *
 *   node scripts/bake-measures.mjs            # every city, writes src/data/city-measures.json
 *   node scripts/bake-measures.mjs --only kranj,ljubljana --out /tmp/try.json
 *
 * A value that could not be read is written as null, never as zero, and the
 * reason is kept in `failed` so a reader can tell a gap from a city.
 */
import { createServer } from 'vite'
import { chromium } from 'playwright'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : null }
const only = arg('only')?.split(',').filter(Boolean) ?? null
const out = path.resolve(root, arg('out') ?? 'src/data/city-measures.json')
const LANES = Number(arg('lanes') ?? 3)

const server = await createServer({ root, logLevel: 'error', server: { port: 5199, strictPort: false } })
await server.listen()
const url = server.resolvedUrls.local[0]

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
await page.addInitScript(() => { window.__measureLive = true }) // the sources, not our own prepared files
page.on('pageerror', (e) => console.error('page error:', e.message))
await page.goto(url, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.topbar')

const result = await page.evaluate(async ({ only, lanes }) => {
  const { CITIES } = await import('/src/config/cities.ts')
  const form = await import('/src/data/city-form.ts')
  const walk = await import('/src/data/city-walk.ts')
  const syntax = await import('/src/data/city-syntax.ts')
  const { MEASURES } = await import('/src/lib/measures.ts')
  const { default: PLACES } = await import('/src/data/places.json')

  const cities = only ? CITIES.filter((c) => only.includes(c.id)) : CITIES
  const reading = (c) => ({ buildings: undefined, green: undefined, walk: undefined, syntax: undefined })

  // One city's four sources at a time; `lanes` cities at once. The measurers
  // already queue their own tile reads, so this only keeps the browser sane.
  const waiting = cities.map((c) => c)
  const out = []
  const run = async (city) => {
    const r = reading(city)
    const failed = []
    const attempt = async (key, fn) => {
      for (let tryNo = 0; tryNo < 2; tryNo++) {
        try { r[key] = await fn(); return } catch (err) { if (tryNo === 1) failed.push(`${key}: ${String(err?.message ?? err).slice(0, 120)}`) }
      }
    }
    await Promise.all([
      attempt('buildings', () => form.fetchFormBuildings(city)),
      attempt('green', () => form.fetchFormGreen(city)),
      attempt('walk', () => syntax.fetchCityWalk(city)),
      attempt('syntax', () => syntax.fetchCitySyntax(city)),
    ])
    const values = {}, ranges = {}
    for (const m of MEASURES) {
      const v = m.value(r)
      values[m.id] = typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(4)) : null
      const range = m.range?.(r)
      if (range) ranges[m.id] = range.map((n) => Number(n.toFixed(4)))
    }
    return {
      id: city.id,
      name: city.name,
      country: city.countryName ?? city.country,
      center: city.center,
      place: PLACES.find((p) => p.hub === city.id)?.place,
      values,
      ranges,
      /** Share of building outlines a machine traced from satellite images. */
      tracedPct: r.buildings ? Math.round(r.buildings.tracedPct) : null,
      releases: {
        buildings: r.buildings?.coverage?.osmDate ?? null,
        walk: r.walk?.release ?? null,
        syntax: r.syntax?.release ?? null,
      },
      failed,
    }
  }
  const worker = async () => { while (waiting.length) out.push(await run(waiting.shift())) }
  await Promise.all(Array.from({ length: Math.min(lanes, cities.length) }, worker))
  return { order: cities.map((c) => c.id), cities: out, measures: MEASURES.map((m) => ({ id: m.id, label: m.label, unit: m.unit, digits: m.digits, from: m.from ?? 0 })) }
}, { only, lanes: LANES })

await browser.close()
await server.close()

const byId = new Map(result.cities.map((c) => [c.id, c]))
const cities = result.order.map((id) => byId.get(id))
const releases = [...new Set(cities.flatMap((c) => Object.values(c.releases)).filter(Boolean))].sort()
const baked = {
  version: 1,
  bakedAt: new Date().toLocaleDateString('en-CA'),
  square: 'central 2 x 2 km',
  method: `Measured by this app’s own measurers in a browser (scripts/bake-measures.mjs), ${LANES} cities at a time, from the sources named in each city’s releases.`,
  releases,
  landCover: 'ESA WorldCover 2021, 10 m',
  measures: result.measures,
  cities,
}

await writeFile(out, JSON.stringify(baked, null, 1) + '\n')

const missing = cities.flatMap((c) => Object.entries(c.values).filter(([, v]) => v === null).map(([k]) => `${c.id}/${k}`))
console.log(`${cities.length} cities → ${path.relative(root, out)}`)
console.log(`releases: ${releases.join(', ') || 'none'}`)
console.log(missing.length ? `could not be read (${missing.length}): ${missing.join(' ')}` : 'every measure read for every city')
for (const c of cities) if (c.failed.length) console.log(`  ${c.id}: ${c.failed.join(' | ')}`)
