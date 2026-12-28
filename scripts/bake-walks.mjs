/**
 * One city, one answer: the walk around every named centre that Cityhub, SLIC and
 * SCITI show, measured once with this app's own code and published as one dated
 * file, /data/walk.json. The other sites copy their figures from it, and
 * scripts/check-walks.mjs says when one of them disagrees.
 *
 *   node scripts/bake-walks.mjs                 # every place in src/data/places.json, about 3 minutes
 *   node scripts/bake-walks.mjs th-bangkok yala # only these; the rest keep what they have
 *
 * All places must come from one release of the street map: on a new release, bake
 * everything. A place that could not be read stops the file from being written.
 */
import { build } from 'esbuild'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'public/data/walk.json')
const engine = path.join(await mkdtemp(path.join(tmpdir(), 'walks-')), 'engine.mjs')
await build({
  stdin: { resolveDir: root, contents: `export { measureWalk, readStreets, WALK_SIDE_M } from './src/data/city-walk'` },
  bundle: true, platform: 'node', format: 'esm', outfile: engine, define: { 'import.meta.env': '{}' }, logLevel: 'error',
})
const { measureWalk, readStreets, WALK_SIDE_M } = await import(pathToFileURL(engine).href)

const places = JSON.parse(await readFile(path.join(root, 'src/data/places.json'), 'utf8'))
const only = process.argv.slice(2), idsOf = (p) => [p.hub, p.slic, p.sciti].filter(Boolean)
const old = only.length ? JSON.parse(await readFile(out, 'utf8')) : { places: [] }, before = old.places
const round = (v, d) => (v === null ? null : Number(v.toFixed(d)))

async function measure(p) {
  for (let go = 1; ; go++) try {
    const { tiles, release } = await readStreets([p.lng, p.lat], WALK_SIDE_M)
    const w = measureWalk(tiles, [p.lng, p.lat], release)
    if (w.starts < 8) throw new Error(`only ${w.starts} corners to start from: choose a centre with streets around it`)
    return { ...p, release, starts: w.starts, reach: w.reach.map((v) => round(v, 1)), reachLow: w.reachLow.map((v) => round(v, 1)), reachHigh: w.reachHigh.map((v) => round(v, 1)), drawn: w.drawn.map((v) => round(v, 1)),
      detour: round(w.detour, 3), detourRange: w.detourRange?.map((v) => round(v, 3)) ?? null }
  } catch (error) {
    if (go === 4) throw new Error(`${idsOf(p)[0]}: ${error.message}`)
    await new Promise((done) => setTimeout(done, 3000 * go))
  }
}

const results = [], failed = [], waiting = places.map((p, i) => [p, i])
await Promise.all(Array.from({ length: 5 }, async () => {
  for (let next; (next = waiting.shift());) {
    const [p, i] = next, kept = only.length && !idsOf(p).some((id) => only.includes(id)) && before.find((b) => b.osm === p.osm && b.lat === p.lat && b.lng === p.lng)
    try { results[i] = kept ? { ...kept, ...p, release: old.release } : await measure(p) } catch (error) { failed.push(error.message) }
  }
}))
const releases = [...new Set(results.filter(Boolean).map((r) => r.release))]
if (failed.length || releases.length !== 1) {
  console.error(failed.join('\n') || `two releases of the street map: ${releases.join(', ')}`)
  process.exit(1)
}
const head = {
  version: 1, measuredOn: new Date().toLocaleDateString('en-CA'), release: releases[0],
  source: 'Overture Maps transportation, © OpenStreetMap contributors (ODbL)', licence: 'ODbL-1.0, https://opendatacommons.org/licenses/odbl/1-0/', by: 'Dr Non’s Cityhub, https://hub.nonarkara.org',
  method: 'Walks at 80 m a minute on mapped streets from up to 30 corners within 300 m of the named centre; ground within 50 m of a street counts. reach[t]: % of the straight-line circle reached in t minutes, the middle start. reachLow, reachHigh, detourRange: where the middle half of the starts falls. drawn: the one walk from the centre itself, for a map that shows it. detour: metres walked per straight metre to streets 300 to 960 m away. Two places whose ranges overlap should not be ranked against each other. Hills and waiting to cross are left out.',
}
const rows = results.map(({ release: _, ...r }) => `  ${JSON.stringify(r)}`)
await writeFile(out, `${JSON.stringify(head, null, 1).slice(0, -2)},\n "places": [\n${rows.join(',\n')}\n ]\n}\n`)
console.log(`${results.length} places, streets of ${releases[0]}`)
process.exit(0)
