/**
 * Prepare terrain grids for listed places: /data/places/<id>/terrain.json
 * and terrain-500.json for 500 m clusters. Separate from bake:places so a
 * terrain failure cannot invalidate building or walking files.
 *
 *   node scripts/bake-terrain.mjs
 *   node scripts/bake-terrain.mjs --only bangkok,kranj
 */
import { createServer } from 'vite'
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..'), dir = path.join(root, 'public/data/places')
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : null }
const only = arg('only')?.split(',').filter(Boolean) ?? null

const server = await createServer({ root, logLevel: 'error', server: { port: 5199 } })
await server.listen()
const browser = await chromium.launch()
const page = await browser.newPage()
await page.addInitScript(() => { window.__measureLive = true })
await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' })

const ids = await page.evaluate(async () => (await import('/src/config/clusters.ts')).PLACES.map((c) => c.id))
const waiting = only ?? [...ids], failed = [], skipped = []
if (waiting.some((id) => !ids.includes(id))) throw new Error(`Not a listed place: ${waiting.filter((id) => !ids.includes(id))}`)

async function bake(id) {
  const parts = await page.evaluate(async (id) => {
    const { PLACES } = await import('/src/config/clusters.ts')
    const { measureTerrain } = await import('/src/lib/terrain-load.ts')
    const { sideKey } = await import('/src/data/city-form.ts')
    const place = PLACES.find((c) => c.id === id)
    const city = { ...place, side: undefined }
    const at = city.center.join()
    const pack = (body, side = '') => JSON.stringify({ key: `form/terrain/v1/${at}${side}`, body })
    const full = await measureTerrain(city)
    const out = { terrain: pack(full), unavailable: full.unavailable ?? null }
    if (place.side) {
      const own = await measureTerrain(place)
      out[`terrain-${place.side}`] = pack(own, sideKey(place))
      if (own.unavailable) out.unavailable = [out.unavailable, own.unavailable].filter(Boolean).join(' ')
    }
    return out
  }, id)
  if (parts.unavailable) skipped.push(`${id}: ${parts.unavailable}`)
  await mkdir(path.join(dir, id), { recursive: true })
  for (const [part, text] of Object.entries(parts)) {
    if (part === 'unavailable' || typeof text !== 'string') continue
    await writeFile(path.join(dir, id, `${part}.json`), text)
  }
}

await Promise.all(Array.from({ length: 3 }, async () => {
  while (waiting.length) {
    const id = waiting.shift()
    try { await bake(id); console.log('baked', id) } catch (err) { failed.push(`${id}: ${err.message}`); console.error('failed', id, err) }
  }
}))

await browser.close()
await server.close()
if (skipped.length) console.warn('Terrain marked unavailable:\n' + skipped.join('\n'))
if (failed.length) { console.error(failed.join('\n')); process.exit(1) }
console.log('terrain bake done')
