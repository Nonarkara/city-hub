/** SLIC Index figures for a city: its own numbers, about the city or the country,
 * never about the 2 × 2 km square. Written by scripts/slic-sync.mjs. */
export type Level = 'city' | 'national' | 'derived' | 'composite' | 'missing'
type Reading = [number | null, string]
export interface SlicFigures { name: string; country: string; score: number | null; income: Reading; safety: Reading; tolerance: Reading; creative: number | null }

export const SLIC_ROWS: Array<{ id: string; label: string; unit: string; digits: number; of: (f: SlicFigures) => Reading }> = [
  { id: 'slic-score', label: 'SLIC score', unit: 'of 100', digits: 1, of: (f) => [f.score, 'composite'] },
  { id: 'slic-income', label: 'Left after tax, rent and basics', unit: 'US$ PPP a month', digits: 0, of: (f) => f.income },
  { id: 'slic-safety', label: 'Homicides (lower is safer)', unit: 'per 100,000', digits: 1, of: (f) => f.safety },
  { id: 'slic-tolerance', label: 'Tolerance and pluralism', unit: 'of 100', digits: 0, of: (f) => f.tolerance },
  { id: 'slic-creative', label: 'Creative economy and culture', unit: 'of 100', digits: 0, of: (f) => [f.creative, 'composite'] },
]

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()

/** The hub and SLIC do not always spell a country the same way. */
const country = (s: string) => plain(s).replace('czech republic', 'czechia')

/** Name and country both, so one town's figures never sit under its namesake. */
export function findSlic(all: SlicFigures[], city: { name: string; countryName?: string }): SlicFigures | null {
  if (!city.countryName) return null
  return all.find((f) => plain(f.name) === plain(city.name) && country(f.country) === country(city.countryName!)) ?? null
}
