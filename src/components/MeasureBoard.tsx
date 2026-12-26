import { useEffect, useState } from 'react'
import type { CityConfig } from '../config/cities'
import { fetchFormBuildings, fetchFormGreen } from '../data/city-form'
import { fetchCityWalk } from '../data/city-walk'
import { fetchCitySyntax } from '../data/city-syntax'
import { MEASURES, measuresCsv, type CityReading } from '../lib/measures'
import { SLIC_ROWS, findSlic, type SlicFigures } from '../lib/slic-figures'

// The rail is rebuilt when the lens changes; an open board stays open.
let keptOpen = false

export function MeasureBoard({ cities, colorFor }: { cities: CityConfig[]; colorFor: (id: string) => string }) {
  const [open, setOpen] = useState(keptOpen)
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

  return (
    <section className="bento-tile measure-board">
      <div className="bento-head">
        <span className="bento-k">ALL MEASURES</span>
        {open && <button type="button" className="bento-copy-btn" onClick={download} disabled={reading}>{reading ? 'READING…' : 'CSV'}</button>}
        <button type="button" className="bento-copy-btn" onClick={toggle} aria-expanded={open}>{open ? 'CLOSE' : 'MEASURE'}</button>
      </div>
      {open && MEASURES.map((m) => (
        <Strip key={m.id} id={m.id} label={m.label} unit={m.unit} digits={m.digits} from={m.from} colorFor={colorFor} rows={cities.map((c) => ({ c, v: m.value(at(c)) }))} />
      ))}
      {open && <p className="measure-note">Each city’s central (or chosen) 2 × 2 km, not the whole city. Strips start at zero, detour at 1. — means it could not be read.</p>}
      {open && slic && <>
        <div className="bento-head measure-slic-head"><span className="bento-k">SLIC INDEX</span><span className="bento-tag">{slic.updatedAt.slice(0, 10)}</span></div>
        {SLIC_ROWS.map((row) => (
          <Strip key={row.id} id={row.id} label={row.label} unit={row.unit} digits={row.digits} colorFor={colorFor} rows={cities.map((c) => {
            const found = findSlic(slic.cities, c)
            const [v, level] = found ? row.of(found) : [null, 'not in SLIC']
            return { c, v, level: v === null && found ? 'missing' : level }
          })} />
        ))}
        <p className="measure-note">About the city or its country, not the square. “derived” is calculated, “national” is the country’s figure, “composite” mixes indices, mostly national.</p>
      </>}
    </section>
  )
}

type Row = { c: CityConfig; v: number | null | undefined; level?: string }

function Strip({ id, label, unit, digits, from = 0, rows, colorFor }: { id: string; label: string; unit: string; digits: number; from?: number; rows: Row[]; colorFor: (id: string) => string }) {
  from = Math.min(from, ...rows.map((r) => r.v ?? from)) // a measure can be below zero
  const span = Math.max(from, ...rows.map((r) => r.v ?? from)) - from
  const say = (v: Row['v']) => (v === undefined ? '…' : v === null ? '—' : v.toLocaleString('en', { maximumFractionDigits: digits }))
  return (
    <div className="measure" data-measure={id}>
      <div className="measure-name"><span>{label}</span><small>{unit}</small></div>
      <div className="measure-strip" aria-hidden>
        {rows.map(({ c, v }) => v != null && <i key={c.id} style={{ left: `${span ? ((v - from) / span) * 100 : 0}%`, background: colorFor(c.id) }} />)}
      </div>
      <div className="measure-values">
        {rows.map(({ c, v, level }) => <span key={c.id} title={c.name}><b style={{ color: colorFor(c.id) }} aria-hidden>{c.hudClockLabel}</b><span className="measure-full">{c.name}</span> {say(v)}{level && <em> {level}</em>}</span>)}
      </div>
    </div>
  )
}
