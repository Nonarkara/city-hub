/** Every measure the maps can take of a city's centre, as one table. A missing
 * reading stays null: never zero. */
import type { FormBuildings, FormGreen } from '../data/city-form'
import type { CityWalk } from '../data/city-walk'
import type { CitySyntax } from './space-syntax'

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
  { id: 'reach', label: 'Reach in 10 min on foot', unit: '% of circle', digits: 0, source: (r) => overture(r.walk?.release), value: pick('walk', (w) => w.reach[10] ?? null) },
  { id: 'detour', label: 'Detour', unit: '× straight line', digits: 2, from: 1, source: (r) => overture(r.walk?.release), value: pick('walk', (w) => w.detour) },
  { id: 'turns', label: 'Turning to nearby streets', unit: 'right angles', digits: 1, source: (r) => overture(r.syntax?.release), value: pick('syntax', (s) => s.turns) },
  { id: 'top10', label: 'Through-movement on busiest tenth', unit: '% of distance', digits: 0, source: (r) => overture(r.syntax?.release), value: pick('syntax', (s) => s.top10) },
]

const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`

export function measuresCsv(cities: Array<{ id: string; name: string; center: [number, number] }>, readings: Record<string, CityReading>, today: string): string {
  const rows = [['city', 'centre_lat', 'centre_lng', 'square', 'measure', 'value', 'unit', 'source', 'exported_on']]
  for (const city of cities) for (const m of MEASURES) {
    const r = readings[city.id] ?? {}, v = m.value(r)
    rows.push([/^[=+\-@\t\r]/.test(city.name) ? `'${city.name}` : city.name, String(city.center[1]), String(city.center[0]), 'central 2 x 2 km', m.label, v == null ? '' : v.toFixed(m.digits), m.unit, v == null ? 'no data' : m.source(r), today])
  }
  return rows.map((row) => row.map(cell).join(',')).join('\n')
}
