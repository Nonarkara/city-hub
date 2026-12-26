import { useEffect, useState } from 'react'
import type { CityConfig } from '../config/cities'
import { fetchFormBuildings, fetchFormGreen } from '../data/city-form'
import { fetchCityWalk } from '../data/city-walk'
import { fetchCitySyntax } from '../data/city-syntax'
import { MEASURES, measuresCsv, type CityReading } from '../lib/measures'

// The rail is rebuilt when the lens changes; an open board stays open.
let keptOpen = false

export function MeasureBoard({ cities, colorFor }: { cities: CityConfig[]; colorFor: (id: string) => string }) {
  const [open, setOpen] = useState(keptOpen)
  const [readings, setReadings] = useState<Record<string, CityReading>>({})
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
    const url = URL.createObjectURL(new Blob(['\ufeff' + measuresCsv(cities, Object.fromEntries(cities.map((c) => [c.id, at(c)])), new Date().toLocaleDateString('en-CA'))], { type: 'text/csv' }))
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
      {open && MEASURES.map((m) => {
        const rows = cities.map((c) => ({ c, v: m.value(at(c)) }))
        const from = m.from ?? 0, span = Math.max(from, ...rows.map((r) => r.v ?? 0)) - from
        const say = (v: number | null | undefined) => (v === undefined ? '…' : v === null ? '—' : v.toLocaleString('en', { maximumFractionDigits: m.digits }))
        return (
          <div className="measure" key={m.id} data-measure={m.id}>
            <div className="measure-name"><span>{m.label}</span><small>{m.unit}</small></div>
            <div className="measure-strip" aria-hidden>
              {rows.map(({ c, v }) => v != null && <i key={c.id} style={{ left: `${span ? ((v - from) / span) * 100 : 0}%`, background: colorFor(c.id) }} />)}
            </div>
            <div className="measure-values">
              {rows.map(({ c, v }) => <span key={c.id} title={c.name}><b style={{ color: colorFor(c.id) }} aria-hidden>{c.hudClockLabel}</b><span className="measure-full">{c.name}</span> {say(v)}</span>)}
            </div>
          </div>
        )
      })}
      {open && <p className="measure-note">Each city’s central 2 × 2 km, not the whole city. Strips start at zero, detour at 1. — means it could not be read.</p>}
    </section>
  )
}
