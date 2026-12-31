import { useEffect, useState } from 'react'
import { CITIES, type CityConfig } from '../config/cities'
import { fetchFormBuildings, fetchFormGreen } from '../data/city-form'
import { fetchCitySyntax, fetchCityWalk } from '../data/city-syntax'
import { MEASURES, measuresCsv, type CityReading, type Measure } from '../lib/measures'
import { SLIC_ROWS, findSlic, type SlicFigures } from '../lib/slic-figures'
import { POPULATION, isBaked, median, ordinal, placeText, rankCorrelationOf, rankIn, spread, type Place, type Reading } from '../lib/population'

/**
 * Every measure, read three ways against the same population:
 *
 *   strips  one line per measure, the whole population as ticks behind the
 *           cities on screen, and where each reading sits in it
 *   rank    every city in order on one measure
 *   plot    one measure against another, across the population
 *
 * A figure on its own says nothing about a city; 37% built is high or low
 * only against the others. The population is fixed — the cities of the
 * registry, measured once by `scripts/bake-measures.mjs` (see
 * lib/population.ts) — so a city typed into the bar or a square chosen on the
 * map is ranked against the registry and never changes anyone else's
 * denominator. It is drawn, and the caption says so.
 */

// The rail is rebuilt when the lens changes; an open board stays open.
let keptOpen = false
let keptMode: Mode = 'strips'
let keptRank = 'built'
let keptX = 'built'
let keptY = 'reach'

type Mode = 'strips' | 'rank' | 'plot'
type Row = { c: CityConfig; v: number | null | undefined; level?: string; range?: [number, number] | null }
/** One city of the population. */
interface PopRow extends Reading { id: string; name: string; code: string; level?: string }
/** Measures made from building outlines, and the cities where a machine traced most of them. */
const FROM_OUTLINES = ['built', 'buildings', 'footprint']
const TRACED = POPULATION.cities.filter((c) => (c.tracedPct ?? 0) > 50).map((c) => c.name)
interface RankRow extends PopRow { on: CityConfig | null; place: Place }
interface Meta { id: string; label: string; unit: string; digits: number; from: number }

const codeOf = (id: string, fallback: string) => CITIES.find((c) => c.id === id)?.hudClockLabel ?? fallback
const say = (v: Row['v'], digits: number) => (v === undefined ? '…' : v === null ? '—' : v.toLocaleString('en', { maximumFractionDigits: digits }))
const slicId = (f: SlicFigures) => `${f.name}|${f.country}`

/** The registry on one measure. */
function measurePopulation(m: Measure): PopRow[] {
  return spread(m.id).map((r) => ({ ...r, code: codeOf(r.id, r.name) }))
}

/** SLIC's own cities on one row, at whatever level each was published. */
function slicPopulation(row: (typeof SLIC_ROWS)[number], slic: { cities: SlicFigures[] }): PopRow[] {
  const listed = new Map(CITIES.map((c) => [findSlic(slic.cities, c), c] as const))
  return slic.cities.flatMap((f) => {
    const [v, level] = row.of(f)
    return typeof v === 'number' ? [{ id: slicId(f), name: f.name, code: listed.get(f)?.hudClockLabel ?? f.name, value: v, level }] : []
  })
}

/** Where a reading sits among the population, leaving out the reader's own entry. */
const placeAmong = (pop: PopRow[], selfId: string | null, v: number | null | undefined, range?: [number, number] | null) => rankIn(pop.filter((p) => p.id !== selfId), v, false, range)
const rangeOf = (r: Reading): [number, number] | null => (r.low !== undefined && r.high !== undefined ? [r.low, r.high] : null)

export function MeasureBoard({ cities: shown, colorFor }: { cities: CityConfig[]; colorFor: (id: string) => string }) {
  // One size of square for every row, or the places would not be places among equals.
  const small = shown.filter((c) => c.side)
  const cities = shown.map((c) => (c.side ? { ...c, side: undefined } : c))
  const [open, setOpen] = useState(keptOpen)
  const [mode, setMode] = useState<Mode>(keptMode)
  const [rankId, setRankId] = useState(keptRank)
  const [xId, setXId] = useState(keptX)
  const [yId, setYId] = useState(keptY)
  const [readings, setReadings] = useState<Record<string, CityReading>>({})
  const [slic, setSlic] = useState<{ updatedAt: string; cities: SlicFigures[] } | null>(null)
  useEffect(() => {
    if (open) void import('../data/slic-figures.json').then((m) => setSlic(m.default as never))
  }, [open])
  const places = cities.map((c) => c.center.join()).join('|')

  useEffect(() => {
    if (!open) return
    let live = true
    for (const city of cities) {
      const keep = (patch: CityReading) => { if (live) setReadings((all) => ({ ...all, [city.center.join()]: { ...all[city.center.join()], ...patch } })) }
      fetchFormBuildings(city).then((buildings) => keep({ buildings }), () => keep({ buildings: null }))
      fetchFormGreen(city).then((green) => keep({ green }), () => keep({ green: null }))
      fetchCityWalk(city).then((walk) => keep({ walk }), () => keep({ walk: null }))
      fetchCitySyntax(city).then((syntax) => keep({ syntax }), () => keep({ syntax: null }))
    }
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cities are identified by where they are
  }, [open, places])

  const at = (c: CityConfig) => readings[c.center.join()] ?? {}
  const toggle = () => { keptOpen = !open; setOpen(!open) }
  const download = () => {
    const url = URL.createObjectURL(new Blob(['\ufeff' + measuresCsv(cities, Object.fromEntries(cities.map((c) => [c.id, at(c)])), new Date().toLocaleDateString('en-CA'), slic)], { type: 'text/csv' }))
    Object.assign(document.createElement('a'), { href: url, download: `cityhub-${cities.map((c) => c.id).join('-')}.csv` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const reading = cities.some((c) => MEASURES.some((m) => m.value(at(c)) === undefined))

  /** One measure or SLIC row, with the fixed population it is read against. */
  const populationFor = (id: string): { pop: PopRow[]; meta: Meta; slic: boolean; valueOf: (c: CityConfig) => number | null | undefined; selfIdOf: (c: CityConfig) => string | null; rangeFor?: (c: CityConfig) => [number, number] | null } | null => {
    const m = MEASURES.find((x) => x.id === id)
    if (m) return { pop: measurePopulation(m), meta: { id: m.id, label: m.label, unit: m.unit, digits: m.digits, from: m.from ?? 0 }, slic: false, valueOf: (c) => m.value(at(c)), selfIdOf: (c) => c.id, rangeFor: (c) => m.range?.(at(c)) ?? null }
    const s = SLIC_ROWS.find((x) => x.id === id)
    if (s && slic) return { pop: slicPopulation(s, slic), meta: { id: s.id, label: s.label, unit: s.unit, digits: s.digits, from: 0 }, slic: true, valueOf: (c) => { const f = findSlic(slic.cities, c); return f ? s.of(f)[0] : null }, selfIdOf: (c) => { const f = findSlic(slic.cities, c); return f ? slicId(f) : null } }
    return null
  }

  /** The population, with the cities on screen read live in place of their own entry, and the others added. */
  const rankRows = (p: NonNullable<ReturnType<typeof populationFor>>): RankRow[] => {
    const rows: RankRow[] = p.pop.map((r) => ({ ...r, on: null, place: placeAmong(p.pop, r.id, r.value, rangeOf(r))! }))
    for (const c of cities) {
      const v = p.valueOf(c), selfId = p.selfIdOf(c), range = p.rangeFor?.(c)
      const hit = rows.find((r) => r.id === selfId)
      if (hit) { hit.on = c; if (typeof v === 'number') { hit.value = v; hit.place = placeAmong(p.pop, selfId, v, range)! } continue }
      if (typeof v === 'number') rows.push({ id: c.id, name: c.name, code: c.hudClockLabel, value: v, on: c, place: placeAmong(p.pop, null, v, range)! })
    }
    return rows.sort((a, b) => b.value - a.value)
  }

  const ranked = populationFor(rankId) ?? populationFor('built')!
  const rankList = rankRows(ranked)
  const x = MEASURES.find((m) => m.id === xId) ?? MEASURES[0]
  const y = MEASURES.find((m) => m.id === yId) ?? MEASURES[5]
  const xPop = measurePopulation(x), yPop = measurePopulation(y)
  const extras = cities.filter((c) => !isBaked(c.id))
  const sources = `Overture Maps ${POPULATION.releases.join(' / ')} and ${POPULATION.landCover}`
  const pick = (id: string, onChange: (v: string) => void, label: string, withSlic = true) => (
    <select className="measure-pick" aria-label={label} value={id} onChange={(e) => onChange(e.target.value)}>
      <optgroup label="Measured on the square">{MEASURES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</optgroup>
      {withSlic && slic && <optgroup label="SLIC Index">{SLIC_ROWS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</optgroup>}
    </select>
  )

  return (
    <section className="bento-tile measure-board">
      <div className="bento-head">
        <span className="bento-k">ALL MEASURES</span>
        {open && <button type="button" className="bento-copy-btn" onClick={download} disabled={reading}>{reading ? 'READING…' : 'CSV'}</button>}
        <button type="button" className="bento-copy-btn" onClick={toggle} aria-expanded={open}>{open ? 'CLOSE' : 'MEASURE'}</button>
      </div>
      {open && (
        <div className="measure-modes" role="group" aria-label="How to read the population">
          {(['strips', 'rank', 'plot'] as const).map((m) => (
            <button key={m} type="button" className="bento-copy-btn" aria-pressed={mode === m} onClick={() => { keptMode = m; setMode(m) }}>{m}</button>
          ))}
        </div>
      )}

      {open && mode === 'strips' && MEASURES.map((m) => (
        <Strip key={m.id} id={m.id} label={m.label} unit={m.unit} digits={m.digits} from={m.from} colorFor={colorFor} pop={measurePopulation(m)} selfIdOf={(c) => c.id} rows={cities.map((c) => ({ c, v: m.value(at(c)), range: m.range?.(at(c)) }))} />
      ))}
      {open && mode === 'strips' && <p className="measure-note">Each city’s central (or chosen) 2 × 2 km, not the whole city. Ticks are the {POPULATION.cities.length} cities of the registry, measured {POPULATION.bakedAt} from {sources}; the tall rule is their median. Strips start at zero, detour at 1. Walks are the middle of many starts near the centre, with the range of the middle half; a place such as 4–9 means the ranges overlap. — means it could not be read.{small.length ? ` ${small.map((c) => c.name).join(' and ')}: here the 2 × 2 km around ${small.length > 1 ? 'them' : 'it'}, not the 500 m on the map, so the figures differ.` : ''}{extras.length ? ` ${extras.map((c) => c.name).join(' and ')} ${extras.length > 1 ? 'are' : 'is'} not in the registry: drawn, and ranked against the registry alone, so the others keep their place out of ${POPULATION.cities.length}.` : ''}</p>}
      {open && mode === 'strips' && slic && <>
        <div className="bento-head measure-slic-head"><span className="bento-k">SLIC INDEX</span><span className="bento-tag">{slic.updatedAt.slice(0, 10)}</span></div>
        {SLIC_ROWS.map((row) => (
          <Strip key={row.id} id={row.id} label={row.label} unit={row.unit} digits={row.digits} colorFor={colorFor} pop={slicPopulation(row, slic)} selfIdOf={(c) => { const f = findSlic(slic.cities, c); return f ? slicId(f) : null }} rows={cities.map((c) => {
            const found = findSlic(slic.cities, c)
            const [v, level] = found ? row.of(found) : [null, 'not in SLIC']
            return { c, v, level: v === null && found ? 'missing' : level }
          })} />
        ))}
        <p className="measure-note">About the city or its country, not the square. “derived” is calculated, “national” is the country’s figure, “composite” mixes indices, mostly national. Ticks are all {slic.cities.length} cities SLIC publishes, at whatever level each was published.</p>
      </>}

      {open && mode === 'rank' && <>
        <div className="measure-picks">
          {pick(ranked.meta.id, (v) => { keptRank = v; setRankId(v) }, 'Measure to rank the cities on')}
          <span className="bento-tag">{ranked.meta.unit}</span>
        </div>
        <RankList meta={ranked.meta} rows={rankList} colorFor={colorFor} />
        <p className="measure-note">{ranked.slic
          ? `Every city SLIC publishes for this row, highest first, at whatever level each was published. Equal readings share a place.`
          : `Every city in the registry, highest first, measured ${POPULATION.bakedAt}. The cities on your screen are coloured, and read live where a reading came back. Equal readings share a place.`}
          {ranked.pop.some((p) => p.low !== undefined) ? ' Each walk is measured from many starts near the centre. Where the ranges of two cities overlap, neither is ranked above the other: 4–9 means a place somewhere from 4th to 9th.' : ''}
          {FROM_OUTLINES.includes(ranked.meta.id) && TRACED.length ? ` In ${TRACED.join(', ')} most building outlines were traced by machine from satellite images, so compare those loosely.` : ''}
          {rankList.some((r) => r.on && !ranked.pop.some((p) => p.id === r.id)) ? ` A city on your screen that is not in the registry is ranked against the registry alone, so it can be 1st of ${ranked.pop.length + 1}.` : ''}</p>
      </>}

      {open && mode === 'plot' && <>
        <div className="measure-picks measure-picks--stack">
          <div className="measure-axis"><span aria-hidden>→</span>{pick(x.id, (v) => { keptX = v; setXId(v) }, 'Measure along the bottom', false)}</div>
          <div className="measure-axis"><span aria-hidden>↑</span>{pick(y.id, (v) => { keptY = v; setYId(v) }, 'Measure up the side', false)}</div>
        </div>
        <FormPlot x={x} y={y} xPop={xPop} yPop={yPop} cities={cities} at={at} colorFor={colorFor} />
      </>}
    </section>
  )
}

function Strip({ id, label, unit, digits, from = 0, rows, pop, selfIdOf, colorFor }: { id: string; label: string; unit: string; digits: number; from?: number; rows: Row[]; pop: PopRow[]; selfIdOf: (c: CityConfig) => string | null; colorFor: (id: string) => string }) {
  const values = pop.map((p) => p.value)
  const lo = Math.min(from, ...values, ...rows.map((r) => r.v ?? from)) // a measure can be below zero
  const hi = Math.max(from, ...values, ...rows.map((r) => r.v ?? from))
  const span = hi - lo
  const x = (v: number) => (span ? ((v - lo) / span) * 100 : 0)
  const med = median(values)
  return (
    <div className="measure" data-measure={id}>
      <div className="measure-name"><span>{label}</span><small>{unit}</small></div>
      <div className="measure-strip" aria-hidden>
        {pop.map((p) => <i key={p.id} className="measure-tick" style={{ left: `${x(p.value)}%` }} />)}
        {med !== null && <i className="measure-median" style={{ left: `${x(med)}%` }} />}
        {rows.map(({ c, v }) => typeof v === 'number' && <i key={c.id} className="measure-dot" style={{ left: `${x(v)}%`, background: colorFor(c.id) }} />)}
      </div>
      <div className="measure-values">
        {rows.map(({ c, v, level, range }) => {
          const place = placeAmong(pop, selfIdOf(c), v, range)
          return (
            <span key={c.id} title={c.name}>
              <b style={{ color: colorFor(c.id) }} aria-hidden>{c.hudClockLabel}</b><span className="measure-full">{c.name}</span> {say(v, digits)}{range && ` (${range[0].toFixed(digits)}–${range[1].toFixed(digits)})`}
              {level && <em> {level}</em>}
              {place && <em className="measure-place"><span aria-hidden> {placeText(place)}/{place.of}</span><span className="measure-full">, {placeText(place, ordinal)} highest of {place.of}</span></em>}
            </span>
          )
        })}
      </div>
    </div>
  )
}

function RankList({ meta, rows, colorFor }: { meta: Meta; rows: RankRow[]; colorFor: (id: string) => string }) {
  if (!rows.length) return <p className="measure-note">No city has a reading for this measure.</p>
  const lo = Math.min(meta.from, ...rows.map((r) => r.value)), hi = Math.max(meta.from, ...rows.map((r) => r.value))
  return (
    <div className="measure-ranks">
      {rows.map((r) => {
        const colour = r.on ? colorFor(r.on.id) : undefined
        return (
          <div key={r.id} className="measure-rank" data-on={r.on ? '' : undefined} title={`${r.name}: ${r.value.toLocaleString('en', { maximumFractionDigits: meta.digits })} ${meta.unit}${r.level ? ` (${r.level})` : ''}`}>
            <span className="measure-rank-place">{placeText(r.place)}</span>
            <span className="measure-rank-name" style={colour ? { color: colour } : undefined}>{r.name}</span>
            <span className="measure-rank-bar" aria-hidden><i style={{ width: `${((r.value - lo) / (hi - lo || 1)) * 100}%`, background: colour }} /></span>
            <span className="measure-rank-value">{r.value.toLocaleString('en', { maximumFractionDigits: meta.digits })}</span>
            {r.level && <span className="measure-full">{r.level}</span>}
          </div>
        )
      })}
    </div>
  )
}

/** What the rank correlation says, in words that are true for a negative one too. */
function verdict(rho: number, n: number): string {
  const size = Math.abs(rho), s = rho.toFixed(2).replace('-', '−')
  if (size < 0.15) return `the order of the ${n} cities barely agrees on the two measures (ρ = ${s}), so there is no pattern to explain`
  if (size < 0.4) return `the order of the ${n} cities ${rho > 0 ? 'agrees a little' : 'runs a little opposite'} on the two measures (ρ = ${s}), which is not a cause`
  return `the order of the ${n} cities ${rho > 0 ? 'agrees' : 'runs opposite'} on the two measures (ρ = ${s}): where one is high the other is ${rho > 0 ? 'high' : 'low'}, which is not a cause`
}

function FormPlot({ x, y, xPop, yPop, cities, at, colorFor }: { x: Measure; y: Measure; xPop: PopRow[]; yPop: PopRow[]; cities: CityConfig[]; at: (c: CityConfig) => CityReading; colorFor: (id: string) => string }) {
  const W = 240, H = 176, L = 26, R = 10, T = 12, B = 26
  const byId = new Map(yPop.map((p) => [p.id, p.value]))
  const population = xPop.filter((p) => byId.has(p.id)).map((p) => ({ id: p.id, code: p.code, name: p.name, xv: p.value, yv: byId.get(p.id)!, on: null as CityConfig | null }))
  const drawn = [...population]
  for (const c of cities) {
    const xv = x.value(at(c)), yv = y.value(at(c))
    if (typeof xv !== 'number' || typeof yv !== 'number') continue
    const hit = drawn.find((p) => p.id === c.id)
    if (hit) { hit.on = c; hit.xv = xv; hit.yv = yv; continue }
    drawn.push({ id: c.id, code: c.hudClockLabel, name: c.name, xv, yv, on: c })
  }
  if (!population.length) return <p className="measure-note">No city in the registry has a reading for both measures, so there is nothing to plot.</p>
  const xs = drawn.map((p) => p.xv), ys = drawn.map((p) => p.yv)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const px = (v: number) => L + ((v - x0) / (x1 - x0 || 1)) * (W - L - R)
  const py = (v: number) => H - B - ((v - y0) / (y1 - y0 || 1)) * (H - T - B)
  const mx = median(population.map((p) => p.xv)), my = median(population.map((p) => p.yv))
  const rho = rankCorrelationOf(population.map((p) => ({ id: p.id, x: p.xv, y: p.yv })))
  const outside = drawn.length - population.length
  const num = (v: number, digits: number) => v.toLocaleString('en', { maximumFractionDigits: digits })
  const said = rho ? verdict(rho.rho, rho.n) : 'too few cities share both measures to say anything'
  return (
    <>
      <svg className="bento-svg measure-plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${x.label} against ${y.label}: ${said}. ${drawn.filter((p) => p.on).map((p) => `${p.name}: ${num(p.xv, x.digits)} ${x.unit}, ${num(p.yv, y.digits)} ${y.unit}`).join('. ')}`}>
        <line className="measure-plot-axis" x1={L} x2={W - R} y1={H - B} y2={H - B} />
        <line className="measure-plot-axis" x1={L} x2={L} y1={T} y2={H - B} />
        {mx !== null && <line className="measure-plot-median" x1={px(mx)} x2={px(mx)} y1={T} y2={H - B} />}
        {my !== null && <line className="measure-plot-median" x1={L} x2={W - R} y1={py(my)} y2={py(my)} />}
        {drawn.map((p) => {
          const cx = px(p.xv), cy = py(p.yv)
          if (!p.on) return <circle key={p.id} cx={cx} cy={cy} r={2} className="measure-plot-dot" />
          // A label at the right edge is turned round rather than cut off.
          const left = cx > W - R - 26
          return <g key={p.id}><circle cx={cx} cy={cy} r={3.5} fill={colorFor(p.on.id)} /><text className="bento-svg-code" x={left ? cx - 6 : cx + 6} y={cy + 3} textAnchor={left ? 'end' : 'start'}>{p.code}</text></g>
        })}
        <text className="bento-svg-tick" x={L - 4} y={py(y1) + 3} textAnchor="end">{num(y1, y.digits)}</text>
        <text className="bento-svg-tick" x={L - 4} y={py(y0) + 3} textAnchor="end">{num(y0, y.digits)}</text>
        <text className="bento-svg-tick" x={L} y={H - 9}>{num(x0, x.digits)}</text>
        <text className="bento-svg-tick" x={W - R} y={H - 9} textAnchor="end">{num(x1, x.digits)}</text>
      </svg>
      <p className="measure-note">
        <span className="measure-plot-key">{x.label} → · {y.label} ↑</span>
        {` One 2 × 2 km square per city, measured ${POPULATION.bakedAt}: ${said}.`}
        {outside > 0 && ` ${outside} ${outside > 1 ? 'cities' : 'city'} on your screen outside the registry ${outside > 1 ? 'are' : 'is'} drawn but not counted.`}
      </p>
    </>
  )
}
