/** One to four cities, the hub's own map panes, and one row of buttons that changes them all. */
import { SITE } from '../config/site'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Marker, type Map as MapLibreMap, type MapMouseEvent } from 'maplibre-gl'
import { CompareMapPane } from './SplitCompare'
import { embedUrl, linkFits, metresApart, MOST_LINKS, parseEmbed } from '../lib/embed'
import { fetchWhatIf } from '../data/city-syntax'
import { fromGround } from '../lib/linked-camera'
import { MAX_MINUTES, type CityWalk, type Link } from '../data/city-walk'
import type { Flow, Ground, Structure } from '../lib/form-layers'
import type { CityConfig } from '../config/cities'
import { LANG, t } from '../lib/embed-words'

const GROUNDS: Array<[Ground | null, string]> = [[null, 'Satellite'], ['figure', 'Figure-ground'], ['green', 'Green'], ['shade', 'Sun']]
const ON_TOP: Array<[Structure, string]> = [['move', 'Walking'], ['image', 'City image'], ['syntax', 'Space syntax']]

const angle = (tilted: boolean) => (tilted ? { bearing: 20, pitch: 60 } : { bearing: 0, pitch: 0 })
const home = (tilted: boolean, mpp = tilted ? 2.5 : 4) => ({ east: 0, north: 0, mpp, ...angle(tilted) })
const nothing = () => {}
/** A phone has one row for eight buttons: the long names lose their tails there. */
const PHONE: Record<string, [string, string]> = { 'Figure-ground': ['Figure', '-ground'], Walking: ['Walk', 'ing'], 'City image': ['Image', ''], 'Space syntax': ['Syntax', ''] }
const short = (label: string) => (LANG !== 'en' || !PHONE[label] ? t(label) : <>
  <span className="embed-long">{label}</span><span className="embed-short" aria-hidden="true">{PHONE[label][0]}</span>
</>)

export default function EmbedView() {
  const asked = useMemo(() => parseEmbed(location.search), [])
  if (!asked) return (
    <p className="embed-help">Say where: <code>/embed?at=46.2389,14.3556&amp;name=Kranj</code> (latitude, longitude). <a href="/use" target="_blank" rel="noopener">Make the line here</a>.</p>
  )
  return <Embedded {...asked} />
}

function Embedded({ city, cities, view, sat, links: asked }: NonNullable<ReturnType<typeof parseEmbed>>) {
  const [ground, setGround] = useState(view.ground)
  const [over, setOver] = useState(view.over)
  const [flow, setFlow] = useState<Flow>(view.flow)
  const [minutes, setMinutes] = useState(view.min)
  const [hour, setHour] = useState(view.hour)
  const [tilted, setTilted] = useState(view.is3d)
  const tiltRef = useRef(tilted)
  tiltRef.current = tilted
  const many = cities.length > 1
  const maps = useRef<Array<MapLibreMap | null>>([])
  /** The only map, for what one city alone can do. */
  const map = useRef<MapLibreMap | null>(null)
  const [mapped, setMapped] = useState(false)
  const jump = (i: number, to: CityConfig, mpp?: number) => {
    const m = maps.current[i]
    if (!m) return
    const at = fromGround(home(tiltRef.current, mpp), to.center)
    // A resize refits the square: it must not turn the view back.
    m.jumpTo(tiltRef.current && m.getPitch() > 0 ? { ...at, bearing: m.getBearing() } : at)
  }
  // "What if?": streets somebody imagines, and the walk measured again with them.
  const [links, setLinks] = useState<Link[]>(asked ?? [])
  const [drawing, setDrawing] = useState(asked !== null)
  const [first, setFirst] = useState<[number, number] | null>(null)
  const [what, setWhat] = useState<{ walk: CityWalk; of: Link[] } | null>(null)
  const [trouble, setTrouble] = useState('')
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState('')
  const imagining = drawing && over === 'move' && !many
  /** What a model is, is the same for every city: said once, under them all. */
  const oneNote = many && over === 'syntax'
  useEffect(() => {
    setCopied('')
    setFailed(false)
    if (!imagining) { setWhat(null); return }
    // With no path drawn too: before and after must come from the same day's streets,
    // and the prepared walk may be older than the streets a path is tried on.
    let live = true
    fetchWhatIf(city, links).then((walk) => { if (live) setWhat({ walk, of: links }) }, (error: Error) => {
      if (!live) return
      // Only the link that found no street goes; a failed download loses nobody's idea.
      const nowhere = /no street there: (\d+)/.exec(error.message)
      if (!nowhere) return setFailed(true)
      setTrouble('No street within 60 m of one end. Try again.')
      setLinks(links.filter((_, i) => i !== Number(nowhere[1])))
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imagining, links])
  useEffect(() => {
    const m = map.current
    if (!m || !imagining) return
    const dot = first && new Marker({ element: Object.assign(document.createElement('i'), { className: 'embed-dot' }) }).setLngLat(first).addTo(m)
    const put = (here: [number, number]) => {
      if (first && metresApart([first, here]) < 10) return // a double press
      setTrouble('')
      if (links.length >= MOST_LINKS) return setTrouble('Five paths at most. Undo one first.')
      if (!first) return setFirst(here)
      setFirst(null)
      if (linkFits([first, here])) setLinks([...links, [first, here]])
      else setTrouble('Keep the new path under 1 km.')
    }
    const press = (e: MapMouseEvent) => put([e.lngLat.lng, e.lngLat.lat])
    // By keyboard: the arrows move the map under a cross, Enter puts the point there.
    const enter = (e: KeyboardEvent) => { if (e.key === 'Enter') { const c = m.getCenter(); put([c.lng, c.lat]) } }
    const canvas = m.getCanvas()
    canvas.addEventListener('keydown', enter)
    m.on('click', press)
    m.getCanvas().style.cursor = 'crosshair'
    return () => { m.off('click', press); canvas.removeEventListener('keydown', enter); m.getCanvas().style.cursor = ''; dot?.remove() }
  }, [imagining, first, mapped, links])
  const w = imagining && links.length ? what?.walk : undefined
  const before = imagining && !links.length && what?.of.length === 0 ? what.walk : undefined
  const pct = (v: number) => Math.round(v)
  const share = () => {
    const url = embedUrl(city, { ground, over, is3d: tilted, flow, min: minutes, hour, el: null, lang: LANG, sat, links })
    Promise.resolve().then(() => navigator.clipboard.writeText(url)).then(() => setCopied('Copied'), () => { window.open(url, '_blank', 'noopener') }) // a framed page may not copy: open it there instead
  }
  /** The reader has touched something: the view is theirs, and stays still. */
  const halted = useRef(false)
  const halt = () => { halted.current = true }

  useEffect(() => { document.title = `${cities.map((c) => c.name).join(', ')} · Dr Non's Cityhub™` }, [cities])
  useEffect(() => { document.documentElement.lang = LANG === 'zh' ? 'zh-Hans' : LANG }, [])
  useEffect(() => { maps.current.forEach((m) => m?.easeTo({ ...angle(tilted), duration: 500 })) }, [tilted])
  // A slow orbit in 3D: 3° a second, until the first press, key or wheel.
  // Turning 3D on again starts it again. Never for reduced motion.
  useEffect(() => {
    if (!tilted || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    halted.current = false
    const from = performance.now() + 2000
    let last = from, frame = requestAnimationFrame(function turn(now) {
      if (halted.current) return
      // A hidden tab hands back one long frame: it must not leap.
      for (const m of maps.current) if (m && now > from && !m.isMoving()) m.setBearing(m.getBearing() + (Math.min(now - last, 100) * 3) / 1000)
      last = Math.max(now, from)
      frame = requestAnimationFrame(turn)
    })
    return () => cancelAnimationFrame(frame)
  }, [tilted])

  return (
    <div className="split-compare embed" onPointerDownCapture={halt} onTouchStartCapture={halt} onWheelCapture={halt} onKeyDownCapture={halt}>
      <div className="embed-bar" role="toolbar" aria-label={t('Views of {name}', { name: cities.map((c) => c.name).join(', ') })}>
        <div role="group" aria-label={t('Ground')}>
          {GROUNDS.filter(([g]) => (g !== 'shade' || cities.every((c) => c.timezone)) && (g || sat)).map(([g, label]) => (
            <button key={label} type="button" aria-label={t(label)} aria-pressed={ground === g} onClick={() => setGround(g)}>{short(label)}</button>
          ))}
        </div>
        <div role="group" aria-label={t('On top')}>
          {ON_TOP.map(([o, label]) => (
            <button key={o} type="button" aria-label={t(label)} aria-pressed={over === o} onClick={() => setOver(over === o ? null : o)}>{short(label)}</button>
          ))}
          <button type="button" aria-pressed={tilted} onClick={() => setTilted(!tilted)}>3D</button>
        </div>
        {over === 'move' && !many && <button type="button" aria-pressed={drawing} onClick={() => { setDrawing(!drawing); setFirst(null); setWhat(null); setTrouble('') }}>{t('What if?')}</button>}
        {over === 'move' && <label>{minutes} {t('min')}<input type="range" aria-label={t('Minutes of walking')} min={1} max={MAX_MINUTES} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></label>}
        {over === 'syntax' && (
          <div role="group" aria-label={t('Movement read as')}>
            {(['through', 'to'] as const).map((f) => <button key={f} type="button" aria-pressed={flow === f} onClick={() => setFlow(f)}>{t(f === 'through' ? 'Through' : 'To')}</button>)}
          </div>
        )}
        {ground === 'shade' && <label>{hour}:00<input type="range" aria-label={t('Hour of the day')} min={7} max={18} value={hour} onChange={(e) => setHour(Number(e.target.value))} /></label>}
      </div>
      {imagining && <div className="embed-what">
        <p aria-live="polite">{trouble && `${t(trouble)} `}{first ? t('Now press where it should end.') : !links.length ? !trouble && <>{t('Press two points on the map to join them with a new path or bridge.')} <span className="by-keys">{t('By keyboard: arrows, then Enter.')}</span></>
          : failed ? t('The walk could not be measured.') : !w?.what || what?.of !== links ? t('Measuring…') : <>
            <strong>{pct(w.what.reach[minutes])}% → {pct(w.reach[minutes])}%</strong> {t('typical {n}-min walk, with {m} m of new path. Blue: now in reach. An idea, not a plan: height, cost and land are left out.', { n: minutes, m: Math.round(w.what.metres.reduce((a, b) => a + b, 0)) })}
          </>}</p>
        {links.length > 0 && <span>
          {failed && <button type="button" onClick={() => { setTrouble(''); setLinks([...links]) }}>{t('Try again')}</button>}
          <button type="button" onClick={() => { setTrouble(''); setLinks(links.slice(0, -1)) }}>{t('Undo')}</button>
          <button type="button" onClick={share}>{t(copied || 'Copy link')}</button>
        </span>}
      </div>}
      <div className={`split-grid embed-grid${many ? ` embed-grid--many embed-grid--${cities.length}` : ''}${oneNote && ground !== 'shade' ? ' embed-grid--noted' : ''}`}>
        {cities.map((city, i) => <CompareMapPane key={city.id}
          state={{ id: i + 1, cityId: city.id, basemap: 'esri-imagery', date: '' }}
          cities={cities} index={i} isPrimary={i === 0} canRemove={false} cooperative modelSaid={oneNote}
          tokenAvailable={false} trafficOn={false} live={null} liveLoading={false}
          cityElement={over === 'image' ? (LANG === 'en' ? view.el : 'all') : null}
          ground={ground} over={over} flow={flow} minutes={minutes} hour={hour} weather="off" view3d={tilted}
          viewFor={(to, mpp) => fromGround(home(tiltRef.current, mpp), to.center)}
          onHome={(_, mpp) => jump(i, city, mpp)}
          onMap={(_, m) => { maps.current[i] = m; if (i === 0) { map.current = m; setMapped(!!m) } }} walkInstead={w ?? before}
          onChange={nothing} onRemove={nothing} onExplore={nothing} onCity={nothing} sky={null} onPaneReadout={nothing}
        />)}
      </div>
      <p className="embed-credit">{oneNote && <span>{t(flow === 'to' ? 'A model, not a count. Colour: how little turning leads to a street from about 800 m around. Dots still walk through.' : 'A model, not a count: dots walk the ways with the least turning, about 800 m.')} </span>}© OpenStreetMap contributors, Overture Maps, ESA WorldCover, OpenMapTiles.{sat && ' Imagery Esri, Maxar.'} <a href={SITE.url} target="_blank" rel="noopener">Dr Non's Cityhub™</a></p>
    </div>
  )
}
