/** Every measure the maps can take of a city's centre, as one table. A missing
 * reading stays null: never zero. */
import type { FormBuildings, FormGreen } from '../data/city-form'
import type { CityWalk } from '../data/city-walk'
import type { CitySyntax } from './space-syntax'
import { SLIC_ROWS, findSlic, type SlicFigures } from './slic-figures'
import { POPULATION, cityAt, isBaked, median, rankIn, rankOf, spread, type Place } from './population'

/** `undefined` still reading; `null` could not be read. */
export interface CityReading {
  buildings?: FormBuildings | null
  green?: FormGreen | null
  walk?: CityWalk | null
  syntax?: CitySyntax | null
}

export interface Measure {
  id: string
  label: string
  unit: string
  digits: number
  /** Where the strip starts. A detour cannot be shorter than the straight line. */
  from?: number
  source: (r: CityReading) => string
  value: (r: CityReading) => number | null | undefined
  /** Where the middle half of the starts falls, for a measure taken from many. */
  range?: (r: CityReading) => [number, number] | null
}

const pick = <K extends keyof CityReading>(key: K, of: (v: NonNullable<CityReading[K]>) => number | null) =>
  (r: CityReading) => { const v = r[key]; return v == null ? (v as null | undefined) : of(v as NonNullable<CityReading[K]>) }
const overture = (release?: string) => `Overture Maps ${release ?? ''} + OpenStreetMap`.replace('  ', ' ')
const built = (r: CityReading) => overture(r.buildings?.coverage.osmDate)
const cover = () => 'ESA WorldCover 2021, 10 m'

export const MEASURES: Measure[] = [
  { id: 'built', label: 'Built on', unit: '% of area', digits: 0, source: built, value: pick('buildings', (b) => b.builtPct) },
  { id: 'buildings', label: 'Buildings', unit: 'per km²', digits: 0, source: built, value: pick('buildings', (b) => b.perKm2) },
  { id: 'footprint', label: 'Typical footprint', unit: 'm²', digits: 0, source: built, value: pick('buildings', (b) => b.medianM2) },
  { id: 'green', label: 'Green cover', unit: '% of area', digits: 1, source: cover, value: pick('green', (g) => g.greenPct) },
  { id: 'trees', label: 'Tree cover', unit: '% of area', digits: 1, source: cover, value: pick('green', (g) => g.treePct) },
  { id: 'reach', label: 'Reach in 10 min on foot', unit: '% of circle', digits: 0, source: (r) => overture(r.walk?.release), value: pick('walk', (w) => w.reach[10] ?? null), range: ({ walk: w }) => (w?.reachLow ? [w.reachLow[10], w.reachHigh[10]] : null) },
  { id: 'detour', label: 'Detour', unit: '× straight line', digits: 2, from: 1, source: (r) => overture(r.walk?.release), value: pick('walk', (w) => w.detour), range: ({ walk: w }) => w?.detourRange ?? null },
  { id: 'turns', label: 'Turning to nearby streets', unit: 'right angles', digits: 1, source: (r) => overture(r.syntax?.release), value: pick('syntax', (s) => s.turns) },
  { id: 'top10', label: 'Through-movement on busiest tenth', unit: '% of distance', digits: 0, source: (r) => overture(r.syntax?.release), value: pick('syntax', (s) => s.top10) },
]

const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`

/** Where a reading sits, from, to and out of. Both ends are always filled, so nobody sorts on half a place. */
const place = (r: Place | null) => r ? [r.rank, r.to ?? r.rank, r.of].map(String) : ['', '', '']

export function measuresCsv(cities: Array<{ id: string; name: string; countryName?: string; center: [number, number]; place?: string }>, readings: Record<string, CityReading>, today: string, slic?: { updatedAt: string; cities: SlicFigures[] } | null): string {
  const rows = [['city', 'centre_lat', 'centre_lng', 'area', 'measure', 'value', 'unit', 'source', 'exported_on', 'rank_from', 'rank_to', 'of', 'population_median', 'population', 'range_low', 'range_high']]
  const safe = (name: string) => (/^[=+\-@\t\r]/.test(name) ? `'${name}` : name)
  // A city that is not in the registry is ranked against it, so its own row has to say so.
  const bakedFor = (city: { id: string }) => `the ${POPULATION.cities.length} cities of the registry, measured ${POPULATION.bakedAt} from Overture Maps ${POPULATION.releases.join(' / ')} and ${POPULATION.landCover}${isBaked(city.id) ? '' : ', plus this city, which is not in the registry'}`
  for (const city of cities) for (const m of MEASURES) {
    const r = readings[city.id] ?? {}, v = m.value(r), range = m.range?.(r), rank = rankOf(m.id, v, city.id, range), named = city.place ?? cityAt(city.center)?.place
    const med = median(spread(m.id).map((s) => s.value))
    rows.push([safe(city.name), String(city.center[1]), String(city.center[0]), /\.site\.| · site/.test(`${city.id}${city.name}`) ? 'chosen 2 x 2 km' : named ? `2 x 2 km around ${named}` : 'central 2 x 2 km', m.label, v == null ? '' : v.toFixed(m.digits), m.unit, v == null ? 'no data' : m.source(r), today,
      ...place(rank), med == null ? '' : med.toFixed(m.digits), bakedFor(city), ...(range ? range.map((n) => n.toFixed(m.digits)) : ['', ''])])
  }
  if (slic) for (const city of cities) {
    const found = findSlic(slic.cities, city)
    for (const row of SLIC_ROWS) {
      const [v, level] = found ? row.of(found) : [null, 'not in SLIC']
      const all = slic.cities.map((f) => row.of(f)[0]).filter((n): n is number => typeof n === 'number')
      const med = median(all)
      rows.push([safe(city.name), String(city.center[1]), String(city.center[0]), v == null && found ? 'missing' : level, row.label, v == null ? '' : v.toFixed(row.digits), row.unit, v == null ? 'no data' : `SLIC Index, published ${slic.updatedAt.slice(0, 10)}`, today,
        ...place(rankIn(all, v)), med == null ? '' : med.toFixed(row.digits), `the ${slic.cities.length} cities SLIC publishes`, '', '', ''])
    }
  }
  return rows.map((row) => row.map(cell).join(',')).join('\n')
}
