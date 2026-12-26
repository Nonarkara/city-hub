/** Type a city, get it. Cities already listed answer at once; the rest of the
 *  world is looked up after a pause. */
import { useEffect, useState } from 'react'
import type { CityConfig } from '../config/cities'
import { candidateToCityConfig, searchCityBasics, type CityCandidate } from '../lib/city-facts'

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()
const near = (a: CityConfig, b: CityConfig) => Math.abs(a.center[0] - b.center[0]) < 0.15 && Math.abs(a.center[1] - b.center[1]) < 0.15

export function CitySearch({ cities, onPick, onClose }: { cities: CityConfig[]; onPick: (city: CityConfig) => void; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [world, setWorld] = useState<{ for: string; rows: CityCandidate[] | null }>({ for: '', rows: [] })
  const [at, setAt] = useState(0)
  const typed = query.trim()

  useEffect(() => {
    if (typed.length < 2) return
    let live = true
    const timer = setTimeout(() => searchCityBasics(typed).then(
      (rows) => { if (live) setWorld({ for: typed, rows }) },
      () => { if (live) setWorld({ for: typed, rows: null }) },
    ), 400)
    return () => { live = false; clearTimeout(timer) }
  }, [typed])

  const here = typed ? cities.filter((c) => plain(c.name).startsWith(plain(typed))) : []
  const waiting = typed.length >= 2 && world.for !== typed
  const found = world.for === typed ? (world.rows ?? []).map(candidateToCityConfig).filter((c) => !here.some((h) => near(h, c))) : []
  const rows = [...here, ...found].slice(0, 7)
  const pick = (city?: CityConfig) => { if (city) { onPick(city); onClose() } }

  return (
    <div
      className="city-search"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}
    >
      <input
        autoFocus
        value={query}
        placeholder="Type any city…"
        aria-label="Type any city"
        onChange={(e) => { setQuery(e.target.value); setAt(0) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') pick(rows[at])
          else if (e.key === 'ArrowDown') setAt((i) => Math.min(rows.length - 1, i + 1))
          else if (e.key === 'ArrowUp') setAt((i) => Math.max(0, i - 1))
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
      />
      {typed && (
        <ul onMouseDown={(e) => e.preventDefault()}>
          {rows.map((c, i) => (
            <li key={`${c.id} ${c.center.join()}`}>
              <button type="button" className={i === at ? 'is-at' : ''} onClick={() => pick(c)}>
                <b>{c.name}</b> <span>{[c.adminRegion, c.countryName].filter(Boolean).join(', ')}</span>
              </button>
            </li>
          ))}
          {waiting && <li className="city-search-note">Searching…</li>}
          {!waiting && world.for === typed && world.rows === null && <li className="city-search-note">City search is not answering. Try again.</li>}
          {!waiting && !rows.length && world.rows !== null && <li className="city-search-note">{typed.length < 2 ? 'Keep typing.' : 'No city of that name.'}</li>}
          {found.length > 0 && <li className="city-search-note">Place search © OpenStreetMap contributors</li>}
        </ul>
      )}
    </div>
  )
}
