/**
 * Prepare the maps of every listed city and dwelling cluster: buildings, green, the walk, space syntax
 * and Lynch's picture, measured once by the app's own code in a real browser and
 * served from this site as /data/places/<city>/<part>.json (src/data/prepared.ts).
 *
 *   node scripts/bake-places.mjs                    # every city, about 3 minutes
 *   node scripts/bake-places.mjs --only kranj,riga  # only these
 *   node scripts/bake-places.mjs --check --only kranj   # write nothing: say where the files and the sources differ
 *
 * A cluster's buildings and green are prepared twice: its own 500 m square, and the
 * 2 km that walks and space syntax are drawn over.
 * One file a part, not one a city: figure-ground should not wait for the walks.
 * A city that could not be read whole keeps the files it had, and the run fails.
 * After a full run, run bake:measures too: both must come from one map release.
 */
import { createServer } from 'vite'
import { chromium } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..'), dir = path.join(root, 'public/data/places')
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : null }
const only = arg('only')?.split(',').filter(Boolean) ?? null, check = process.argv.includes('--check')

const server = await createServer({ root, logLevel: 'error', server: { port: 5198 } })
await server.listen()
const browser = await chromium.launch()
const page = await browser.newPage()
await page.addInitScript(() => { window.__measureLive = true })
await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' })

const ids = await page.evaluate(async () => (await import('/src/config/clusters.ts')).PREPARED.map((c) => c.id))
const waiting = only ?? [...ids], failed = [], releases = new Set(), changed = []
if (waiting.some((id) => !ids.includes(id))) throw new Error(`Not a listed place: ${waiting.filter((id) => !ids.includes(id))}`)

/** What a reader would see change: not every coordinate, the figures. */
const figures = (part, b) => ({
  buildings: () => ({ built: b.builtPct, count: b.count, median: b.medianM2, release: b.coverage.osmDate }),
  green: () => ({ cover: b.cover }), walk: () => ({ reach: b.reach, detour: b.detour, release: b.release }),
  syntax: () => ({ count: b.count, top10: b.top10, turns: b.turns, release: b.release }), 'whole-image': () => b.amount,
})[part.replace(/-\d+$/, '')]()

async function bake(id) {
  const parts = await page.evaluate(async (id) => {
    const { PREPARED } = await import('/src/config/clusters.ts'), form = await import('/src/data/city-form.ts')
    const streets = await import('/src/data/city-syntax.ts'), image = await import('/src/data/whole-image.ts')
    const place = PREPARED.find((c) => c.id === id), city = { ...place, side: undefined }, at = city.center.join()
    const twice = (ask) => ask().catch(ask)
    const [ownB, ownG, b, g, walk, syntax, whole] = await Promise.all([
      place.side && twice(() => form.fetchFormBuildings(place)), place.side && twice(() => form.fetchFormGreen(place)),
      twice(() => form.fetchFormBuildings(city)), twice(() => form.fetchFormGreen(city)),
      twice(() => streets.fetchCityWalk(city)), twice(() => streets.fetchCitySyntax(city)), twice(() => image.fetchWholeImage(city)),
    ])
    // Six decimals of a degree is a hand's width; the tiles are drawn to half a metre.
    const round = (_, v) => (typeof v === 'number' ? Number(Math.abs(v) < 1 ? v.toPrecision(6) : v.toFixed(6)) : v)
    const file = (key, body, side = '') => JSON.stringify({ key: `form/${key}/${at}${side}`, body }, round)
    return {
      ...(place.side && {
        [`buildings-${place.side}`]: file('buildings/v2', form.packBuildings(ownB), form.sideKey(place)),
        [`green-${place.side}`]: file('green/v1', form.packGreen(ownG, place.center), form.sideKey(place)),
      }),
      buildings: file('buildings/v2', form.packBuildings(b)), green: file('green/v1', form.packGreen(g, city.center)),
      walk: file('walk/v2', walk), 
      // The trips only move dots along streets: a metre is close enough, and they are most of this file.
      syntax: file('syntax/v1', { ...syntax, trips: syntax.trips.map((t) => t.map(([x, y, m]) => [Number(x.toFixed(5)), Number(y.toFixed(5)), Math.round(m)])) }),
      'whole-image': file('whole-image/v1', whole),
    }
  }, id)
  await mkdir(path.join(dir, id), { recursive: true })
  for (const [part, text] of Object.entries(parts)) {
    const file = path.join(dir, id, `${part}.json`), now = JSON.parse(text)
    for (const r of [now.body.release, now.body.coverage?.osmDate]) if (r) releases.add(r)
    if (!check) { await writeFile(file, text); continue }
    const old = await readFile(file, 'utf8').then(JSON.parse, () => null)
    const [a, b] = [old && figures(part, old.body), figures(part, now.body)].map((v) => JSON.stringify(v))
    if (old?.key !== now.key || a !== b) changed.push(`${id}/${part}: ${a?.slice(0, 120)} → ${b.slice(0, 120)}`)
  }
}

await Promise.all(Array.from({ length: 3 }, async () => {
  for (let id; (id = waiting.shift());) await bake(id).then(() => console.log(id), (e) => failed.push(`${id}: ${e.message.split('\n')[0]}`))
}))
await browser.close()
await server.close()
console.log(`street and building releases: ${[...releases].join(', ')}`)
if (changed.length) console.error(`different from the prepared files:\n  ${changed.join('\n  ')}`)
if (failed.length) console.error(`could not be read:\n  ${failed.join('\n  ')}`)
if (releases.size > 1) console.error('two releases of the map in one run: bake again')
process.exit(changed.length || failed.length || releases.size > 1 ? 1 : 0)
