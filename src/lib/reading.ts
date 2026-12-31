/** A sensor value, or null when there is none. '-1', '' and negatives mark an offline sensor. Never 0. */
export function parseReading(v: unknown): number | null {
  if (v == null || (typeof v === 'string' && !v.trim())) return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** The hours since the last gap. Trends read neighbours as one hour apart, so nothing before a gap may join them. */
export function unbroken(history: [unknown, string][]): [number, string][] {
  const read = history.map(([v, t]): [number | null, string] => [parseReading(v), t])
  return read.slice(read.map(([v]) => v).lastIndexOf(null) + 1) as [number, string][]
}

/** SVG path through a series, broken where a value is missing. A lone value still draws a dot (round caps). */
export function gapPath(values: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  return values.map((v, i) => {
    if (v == null) return ''
    const at = `${x(i).toFixed(1)},${y(v).toFixed(1)}`
    return i === 0 || values[i - 1] == null ? `M${at}h0` : `L${at}`
  }).filter(Boolean).join(' ')
}

/** " · 5 H NO DATA" when hours of a forecast are missing, otherwise nothing. */
export function missingHours(hours: { usAqi: number | null }[]): string {
  const n = hours.filter((h) => h.usAqi == null).length
  return n ? ` · ${n} H NO DATA` : ''
}
