/** /use: pick a city, copy the line that shows it on your own page, and how to credit it.
 *  Its own small entry (use.html), so a reader does not download the whole hub. */
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CITIES } from './config/cities'
import { SITE } from './config/site'
import { embedCode, parseEmbed } from './lib/embed'
import type { EmbedLang } from './lib/embed-words'
import type { Ground, Structure } from './lib/form-layers'
import './use.css'

interface Place { osm: string; hub?: string; sciti?: string; city?: string; country: string; place: string; lat: number; lng: number; reach: number[]; reachLow: number[]; reachHigh: number[] }
interface Walks { measuredOn: string; places: Place[] }

const OWN = 'own'
const GROUNDS: Array<[Ground | '', string]> = [['', 'Satellite'], ['figure', 'Figure-ground'], ['green', 'Green'], ['shade', 'Sun']]
const ON_TOP: Array<[Structure | '', string]> = [['', 'Nothing'], ['move', 'Walking'], ['image', 'City image'], ['syntax', 'Space syntax']]
const LANGUAGES: Array<[EmbedLang, string]> = [['en', 'English'], ['th', 'ไทย'], ['zh', '中文'], ['ja', '日本語'], ['ko', '한국어'], ['vi', 'Tiếng Việt']]
const BORROWERS = [['SLIC Index', 'https://slic.nonarkara.org'], ['Smart City Thailand Index', 'https://sciti.nonarkara.org'], ['ASEAN Smart Cities Network', 'https://ascn.nonarkara.org'], ['Axiom', 'https://axiom.nonarkara.org']]

const cityName = (p: Place) => p.city ?? p.place
const label = (p: Place) => (p.city ? `${p.city}: ${p.place}` : p.place)
/** The clock is known only for the hub's own cities and for Thailand; elsewhere Sun stays out. */
const clock = (p: Place) => CITIES.find((c) => c.id === p.hub)?.timezone ?? (p.country === 'Thailand' ? 'Asia/Bangkok' : '')
const longDate = (iso: string) => new Date(`${iso}T00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

function Copy({ text, what }: { text: string; what: string }) {
  const [said, setSaid] = useState('')
  useEffect(() => { setSaid('') }, [text])
  return (
    <button type="button" disabled={!text} onClick={() => {
      // No clipboard at all (an http page) must also end in words, not silence.
      Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => setSaid('Copied'), () => setSaid('Could not copy. Select the text instead.'))
    }}><span aria-live="polite">{said || what}</span></button>
  )
}

function Use() {
  const [walks, setWalks] = useState<Walks | null>(null)
  const [failed, setFailed] = useState(false)
  const [pick, setPick] = useState('')
  const [point, setPoint] = useState('')
  const [name, setName] = useState('')
  const [ground, setGround] = useState<Ground | ''>('figure')
  const [over, setOver] = useState<Structure | ''>('move')
  const [is3d, setIs3d] = useState(false)
  const [lang, setLang] = useState<EmbedLang>('en')

  useEffect(() => {
    fetch('/data/walk.json').then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((w: Walks) => {
      setWalks(w)
      setPick((w.places.find((p) => p.hub === 'bangkok') ?? w.places[0]).osm)
    }).catch(() => { setFailed(true); setPick(OWN) })
  }, [])

  const place = walks?.places.find((p) => p.osm === pick)
  const own = parseEmbed(`?${new URLSearchParams({ at: point, name })}`)?.city
  const tz = place ? clock(place) : ''
  const city = place ? { name: cityName(place), center: [place.lng, place.lat] as [number, number], timezone: tz } : own
  const shown = ground === 'shade' && !tz ? '' : ground
  const code = city ? embedCode(city, { ground: shown || null, over: over || null, is3d, flow: 'through', min: 10, hour: 15, el: null, lang }) : ''
  const src = /src="([^"]+)"/.exec(code)?.[1].replace(SITE.url, '')
  const countries = [...new Set(walks?.places.map((p) => p.country))].sort()
  const credit = walks ? `Walking figures: Dr Non's Cityhub™ (${SITE.url}), measured ${longDate(walks.measuredOn)} on Overture Maps streets, © OpenStreetMap contributors (ODbL).` : ''

  return (
    <main>
      <header>
        <a href="/">Dr Non's Cityhub™</a>
        <h1>Put a city on your own page</h1>
        <p>Pick a city, choose what it shows, copy the line. No key, no sign-up.</p>
      </header>

      <section className="make" aria-label="Choose and copy">
        <div className="choose">
          <label className="wide">City
            <select value={pick} onChange={(e) => setPick(e.target.value)}>
              {!pick && <option value="">Loading cities…</option>}
              <option value={OWN}>A point of my own…</option>
              {countries.map((c) => (
                <optgroup key={c} label={c}>
                  {walks!.places.filter((p) => p.country === c).sort((a, b) => label(a).localeCompare(label(b))).map((p) => <option key={p.osm} value={p.osm}>{label(p)}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          {failed && <p className="wide" role="alert">The list of cities did not load. You can still give a point.</p>}
          {pick === OWN && <>
            <label>Latitude, longitude<input value={point} onChange={(e) => setPoint(e.target.value)} placeholder="46.2389, 14.3556" aria-invalid={!!point && !own} aria-describedby="own-note" /></label>
            <label>Name<input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Kranj" /></label>
            <p id="own-note" className="wide">{point && !own ? 'That is not a point yet. Write it as 46.2389, 14.3556.' : 'Check the point on a map first: it is the middle of the 2 × 2 km square that is measured.'}</p>
          </>}
          <label>Ground
            <select value={shown} onChange={(e) => setGround(e.target.value as Ground | '')}>
              {GROUNDS.filter(([g]) => g !== 'shade' || tz).map(([g, l]) => <option key={g} value={g}>{l}</option>)}
            </select>
          </label>
          <label>On top
            <select value={over} onChange={(e) => setOver(e.target.value as Structure | '')}>
              {ON_TOP.map(([o, l]) => <option key={o} value={o}>{l}</option>)}
            </select>
          </label>
          <label>Language
            <select value={lang} onChange={(e) => setLang(e.target.value as EmbedLang)}>
              {LANGUAGES.map(([l, n]) => <option key={l} value={l} lang={l}>{n}</option>)}
            </select>
          </label>
          <label className="tick"><input type="checkbox" checked={is3d} onChange={(e) => setIs3d(e.target.checked)} /> Open in 3D</label>
          <pre className="wide" tabIndex={0} aria-label="Your line">{code || 'Your line appears here once there is a point.'}</pre>
          <div className="wide main-action"><Copy text={code} what="Copy the line" /><p>The buttons inside the map do not change your line. These choices do.</p></div>
        </div>
        {/* A new frame for each choice: changing src would fill the Back button. */}
        {src ? <iframe key={src} src={src} title={`Preview: ${city!.name}`} /> : <p className="empty">The preview appears here.</p>}
      </section>

      <section className="terms">
        <div>
          <h2>Use the walking figures</h2>
          {place && walks && <p>From {place.place}, ten minutes on foot typically reaches <strong>{Math.round(place.reach[10])}%</strong> of the full circle. Half the starting points fall between {Math.round(place.reachLow[10])} and {Math.round(place.reachHigh[10])}%.</p>}
          <p>All {walks?.places.length ?? ''} places are in <a href="/data/walk.json">one dated file</a> that any site may read. The method is written inside it. Do not rank two cities whose ranges overlap, and name the centre, not only the city.</p>
        </div>
        <div>
          <h2>Give credit</h2>
          <p>The map carries its own credit line. Keep it visible. If you use the figures, add this:</p>
          <blockquote>{credit || 'The credit line did not load.'}</blockquote>
          <Copy text={credit} what="Copy the credit" />
        </div>
        <div>
          <h2>What you may do</h2>
          <p>Show the map on any page. Reuse the figures under the <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL licence</a>: a dataset you build from them and publish stays open. The <a href="https://github.com/Nonarkara/city-hub">code</a> is MIT. The Cityhub™ name and logo are not included.</p>
          <p>Figures change when we measure again, so keep the date. We do not promise the service is always up.</p>
        </div>
      </section>

      <footer>
        <p>Already using it: {BORROWERS.map(([n, url], i) => <span key={url}>{i > 0 && ', '}<a href={url}>{n}</a></span>)}. Using it too? <a href={`mailto:${SITE.contact}?subject=We%20use%20Cityhub`}>Tell us where</a>.</p>
      </footer>
    </main>
  )
}

const webfonts = document.getElementById('webfonts') as HTMLLinkElement | null
if (webfonts) {
  const use = () => { webfonts.media = 'all' }
  if (webfonts.sheet) use()
  else webfonts.addEventListener('load', use)
}
createRoot(document.getElementById('root')!).render(<Use />)
