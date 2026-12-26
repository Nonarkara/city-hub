// Copy SLIC's published figures into the hub. Run after SLIC publishes:
//   node scripts/slic-sync.mjs [path/to/publishedRankingData.json]
// With no path it reads what SLIC last published (origin/main; fetch there first).
// The working copy next door can sit on an old branch, so it is never read.
// Writes src/data/slic-figures.json and refreshes the scores in slic-cityhub.ts,
// so the hub never carries two different numbers for one city.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const from = process.argv[2]
const data = JSON.parse(from ? readFileSync(from, 'utf8') : execFileSync('git', ['-C', new URL('../../slic-index/v3-current', import.meta.url).pathname, 'show', 'origin/main:src/data/publishedRankingData.json'], { encoding: 'utf8', maxBuffer: 1 << 28 }))
if (!data.publishable) throw new Error('SLIC has not marked this file publishable')

const metric = (c, id) => {
  const m = c.metrics[id]
  const n = m?.raw == null || m.raw === '' ? null : Number(m.raw) // some are stored as text
  return Number.isFinite(n) ? [n, m.dataLevel] : [null, 'missing']
}
const figures = data.cities.map((c) => {
  const tolerance = c.metrics.community_tolerance_pluralism
  return {
    name: c.displayName,
    country: c.country,
    score: c.rankingStatus === 'Ranked' ? c.slicScore : null,
    rent: metric(c, 'pressure_rent_to_pay'),
    safety: metric(c, 'viability_personal_safety'),
    tolerance: [tolerance?.score ?? null, tolerance?.dataLevel ?? 'missing'],
    creative: c.creativeScore ?? null,
  }
})
writeFileSync(new URL('../src/data/slic-figures.json', import.meta.url), JSON.stringify({ updatedAt: data.updatedAt, cities: figures }) + '\n')

const ranked = data.cities.filter((c) => c.rankingStatus === 'Ranked').sort((a, b) => a.rank - b.rank)
const file = new URL('../src/data/slic-cityhub.ts', import.meta.url)
let ts = readFileSync(file, 'utf8').replace(/updatedAt: '[^']*'/, `updatedAt: '${data.updatedAt}'`).replace(/globalTotal: \d+/, `globalTotal: ${ranked.length}`)
ts = ts.replace(/\{\n      cityId: '([^']+)',[\s\S]*?\n    \}/g, (block, id) => {
  const c = ranked.find((x) => x.cityId === id)
  if (!c) throw new Error(`${id} is no longer ranked in SLIC`)
  const region = ranked.filter((x) => x.region === c.region)
  const set = { region: `'${c.region}'`, pressureScore: c.pressureScore, viabilityScore: c.viabilityScore, capabilityScore: c.capabilityScore, communityScore: c.communityScore, creativeScore: c.creativeScore, slicScore: c.slicScore, coverageGrade: `'${c.coverageGrade}'`, overallWeightedCoverage: c.overallWeightedCoverage, globalRank: c.rank, regionalRank: region.indexOf(c) + 1, regionalTotal: region.length }
  return Object.entries(set).reduce((out, [k, v]) => out.replace(new RegExp(`\\b${k}: [^,\\n]+`), `${k}: ${v}`), block)
})
writeFileSync(file, ts)
console.log(`SLIC ${data.updatedAt}: ${figures.length} cities, ${ranked.length} ranked`)
