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

interface Place { osm: string; hub?: string; sciti?: string; city: string; country: string; place: string; lat: number; lng: number; reach: number[]; reachLow: number[]; reachHigh: number[] }
interface Walks { measuredOn: string; places: Place[] }

const OWN = 'own'
const GROUNDS: Array<[Ground | '', string, string]> = [['', 'Satellite', 'The city from above'], ['figure', 'Figure-ground', 'Buildings against open space'], ['green', 'Green', 'Trees, grass and shrubs'], ['shade', 'Sun', 'Shadows through the day']]
const ON_TOP: Array<[Structure | '', string, string]> = [['', 'Nothing', ''], ['move', 'Walking', 'how far ten minutes on foot really gets you'], ['image', 'City image', 'the paths, edges, districts, nodes and landmarks people remember'], ['syntax', 'Space syntax', 'the streets most routes would use, from a model']]
const LANGUAGES: Array<[EmbedLang, string]> = [['en', 'English'], ['th', '\u0E44\u0E17\u0E22'], ['zh', '\u4E2D\u6587'], ['ja', '\u65E5\u672C\u8A9E'], ['ko', '한국어'], ['vi', 'Tiếng Việt']]
const BORROWERS = [['SLIC Index', 'https://slic.nonarkara.org'], ['Smart City Thailand Index', 'https://sciti.nonarkara.org'], ['ASEAN Smart Cities Network', 'https://ascn.nonarkara.org'], ['Axiom', 'https://axiom.nonarkara.org']]

const label = (p: Place) => `${p.city}: ${p.place}`
/** People paste a point as they find it: brackets, a space for the comma, a wide comma. */
const tidy = (point: string) => point.replace(/[()[\]°]/g, '').trim().replace(/\s*[,，]\s*|\s+/, ',')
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
  const own = parseEmbed(`?${new URLSearchParams({ at: tidy(point), name })}`)?.city
  // Bangkok has a dozen centres in the list: there the city alone would not say which.
  const twins = walks?.places.filter((p) => p.city === place?.city).length ?? 0
  const tz = place ? clock(place) : ''
  const city = place ? { name: twins > 1 ? `${place.city}, ${place.place}` : place.city, center: [place.lng, place.lat] as [number, number], timezone: tz } : own
  const shown = ground === 'shade' && !tz ? '' : ground
  const code = city ? embedCode(city, { ground: shown || null, over: over || null, is3d, flow: 'through', min: 10, hour: 15, el: null, lang, sat: !shown }) : ''
  // The frame waits for the typing to stop: each new address loads a whole map.
  const [src, setSrc] = useState('')
  useEffect(() => {
    const next = /src="([^"]+)"/.exec(code)?.[1].replace(SITE.url, '') ?? ''
    const wait = setTimeout(() => setSrc(next), pick === OWN ? 700 : 0)
    return () => clearTimeout(wait)
  }, [code, pick])
  const countries = [...new Set(walks?.places.map((p) => p.country))].sort()
  const credit = walks ? `${place ? `${place.city}, walking from ${place.place}: ` : 'Walking figures: '}Dr Non's Cityhub™ (${SITE.url}), measured ${longDate(walks.measuredOn)} on Overture Maps streets, © OpenStreetMap contributors (ODbL).` : ''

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
            <p id="own-note" className="wide" aria-live="polite">{point && !own ? 'That is not a point yet. Write it as 46.2389, 14.3556.' : 'Latitude first. Check in the preview that this is your place: it is the middle of the 2 × 2 km square that is measured.'}</p>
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
          <p className="wide">{GROUNDS.find(([g]) => g === shown)![2]}{over && `; on top, ${ON_TOP.find(([o]) => o === over)![2]}`}.</p>
          <label>Language
            <select value={lang} onChange={(e) => setLang(e.target.value as EmbedLang)}>
              {LANGUAGES.map(([l, n]) => <option key={l} value={l} lang={l === 'zh' ? 'zh-Hans' : l}>{n}</option>)}
            </select>
          </label>
          <label className="tick"><input type="checkbox" checked={is3d} onChange={(e) => setIs3d(e.target.checked)} /> Open in 3D</label>
          <pre className="wide" tabIndex={0} aria-label="Your line">{code || 'Your line appears here once there is a point.'}</pre>
          <div className="wide main-action"><Copy text={code} what="Copy the line" /></div>
          <p className="wide">Paste it where your site takes HTML (in WordPress, a Custom HTML block), or send it to whoever runs the site. The buttons inside the map do not change your line.</p>
        </div>
        {/* A new frame for each choice: changing src would fill the Back button. */}
        {src ? <iframe key={src} src={src} title={`Preview: ${city?.name ?? ''}`} /> : <p className="empty">The preview appears here.</p>}
      </section>

      <section className="terms">
        <div>
          <h2>What if there were a bridge?</h2>
          <p>With Walking on top, press What if? and then two points on the map. The walk is measured again with the new path, and Copy link shares it. <a href="/embed?at=46.23896,14.35552&amp;name=Kranj&amp;view=figure&amp;over=move&amp;sat=0&amp;link=46.23638,14.35408,46.23547,14.35328">Try one over the Sava in Kranj</a>. It is an idea we drew, not a plan.</p>
        </div>
        <div>
          <h2>Use the walking figures</h2>
          {place && walks && <p>From {place.place} in {place.city}, ten minutes on foot typically reaches <strong>{Math.round(place.reach[10])}%</strong> of what you would reach with nothing in the way. Half the starting points fall between {Math.round(place.reachLow[10])} and {Math.round(place.reachHigh[10])}%.</p>}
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
          <p>Show the map on your page. Choose Satellite only for a non-commercial one: those pictures are Esri's, whose <a href="https://goto.arcgis.com/termsofuse/viewsummary">terms</a> ask for a licence for commercial use. Every other ground leaves them out. The rest of the map keeps its makers' terms too.</p>
          <p>Reuse the figures under the <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL licence</a>: a dataset you build from them and publish stays open. The <a href="https://github.com/Nonarkara/city-hub">code</a> is MIT. The Cityhub™ name and logo are not included.</p>
          <p>Compare can also download GeoJSON, a PNG of each map, or a CAD ZIP: one DXF per place, in metres, for Rhino or AutoCAD. Buildings, streets, stops and terrain contours sit on separate layers. Heights that nobody recorded stay empty. Terrain contours are elevation data, not a survey.</p>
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
