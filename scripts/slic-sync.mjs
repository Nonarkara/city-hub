// Copy SLIC's published figures into the hub. Run after SLIC publishes:
//   node scripts/slic-sync.mjs [path/to/publishedRankingData.json]
// Writes src/data/slic-figures.json and refreshes the scores in slic-cityhub.ts,
// so the hub never carries two different numbers for one city.
import { readFileSync, writeFileSync } from 'node:fs'

const from = process.argv[2] ?? new URL('../../slic-index/v3-current/src/data/publishedRankingData.json', import.meta.url)
const data = JSON.parse(readFileSync(from, 'utf8'))
if (!data.publishable) throw new Error('SLIC has not marked this file publishable')

// Cells whose value cannot be what the row says. Withheld until SLIC fixes them.
const WITHHELD = {
  'Milan:pressure_disposable_income_ppp': 'about ten times any other city',
  'Haifa:viability_personal_safety': 'its source is a civilian-harm rate, not homicides',
}
const metric = (c, id) => {
  const m = c.metrics[id]
  const n = m?.raw == null || m.raw === '' ? null : Number(m.raw) // some are stored as text
  const ok = Number.isFinite(n) && !WITHHELD[`${c.displayName}:${id}`]
  return ok ? [n, m.dataLevel] : [null, 'missing']
}
const figures = data.cities.map((c) => {
  const tolerance = c.metrics.community_tolerance_pluralism
  return {
    name: c.displayName,
    country: c.country,
    score: c.rankingStatus === 'Ranked' ? c.slicScore : null,
    income: metric(c, 'pressure_disposable_income_ppp'),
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
