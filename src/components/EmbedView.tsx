/** One city, the hub's own map pane, and the buttons to change what it shows. */
import { SITE } from '../config/site'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { CompareMapPane } from './SplitCompare'
import { parseEmbed } from '../lib/embed'
import { fromGround } from '../lib/linked-camera'
import { MAX_MINUTES } from '../data/city-walk'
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

function Embedded({ city, view }: NonNullable<ReturnType<typeof parseEmbed>>) {
  const [ground, setGround] = useState(view.ground)
  const [over, setOver] = useState(view.over)
  const [flow, setFlow] = useState<Flow>(view.flow)
  const [minutes, setMinutes] = useState(view.min)
  const [hour, setHour] = useState(view.hour)
  const [tilted, setTilted] = useState(view.is3d)
  const tiltRef = useRef(tilted)
  tiltRef.current = tilted
  const map = useRef<MapLibreMap | null>(null)
  const jump = (to: CityConfig, mpp?: number) => {
    const m = map.current
    if (!m) return
    const at = fromGround(home(tiltRef.current, mpp), to.center)
    // A resize refits the square: it must not turn the view back.
    m.jumpTo(tiltRef.current && m.getPitch() > 0 ? { ...at, bearing: m.getBearing() } : at)
  }
  /** The reader has touched something: the view is theirs, and stays still. */
  const halted = useRef(false)
  const halt = () => { halted.current = true }

  useEffect(() => { document.title = `${city.name} · Dr Non's Cityhub™` }, [city.name])
  useEffect(() => { document.documentElement.lang = LANG === 'zh' ? 'zh-Hans' : LANG }, [])
  useEffect(() => { map.current?.easeTo({ ...angle(tilted), duration: 500 }) }, [tilted])
  // A slow orbit in 3D: 3° a second, until the first press, key or wheel.
  // Turning 3D on again starts it again. Never for reduced motion.
  useEffect(() => {
    if (!tilted || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    halted.current = false
    const from = performance.now() + 2000
    let last = from, frame = requestAnimationFrame(function turn(now) {
      if (halted.current) return
      const m = map.current
      // A hidden tab hands back one long frame: it must not leap.
      if (m && now > from && !m.isMoving()) m.setBearing(m.getBearing() + (Math.min(now - last, 100) * 3) / 1000)
      last = Math.max(now, from)
      frame = requestAnimationFrame(turn)
    })
    return () => cancelAnimationFrame(frame)
  }, [tilted])

  return (
    <div className="split-compare embed" onPointerDownCapture={halt} onTouchStartCapture={halt} onWheelCapture={halt} onKeyDownCapture={halt}>
      <div className="embed-bar" role="toolbar" aria-label={t('Views of {name}', { name: city.name })}>
        <div role="group" aria-label={t('Ground')}>
          {GROUNDS.filter(([g]) => g !== 'shade' || city.timezone).map(([g, label]) => (
            <button key={label} type="button" aria-label={t(label)} aria-pressed={ground === g} onClick={() => setGround(g)}>{short(label)}</button>
          ))}
        </div>
        <div role="group" aria-label={t('On top')}>
          {ON_TOP.map(([o, label]) => (
            <button key={o} type="button" aria-label={t(label)} aria-pressed={over === o} onClick={() => setOver(over === o ? null : o)}>{short(label)}</button>
          ))}
          <button type="button" aria-pressed={tilted} onClick={() => setTilted(!tilted)}>3D</button>
        </div>
        {over === 'move' && <label>{minutes} {t('min')}<input type="range" aria-label={t('Minutes of walking')} min={1} max={MAX_MINUTES} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></label>}
        {over === 'syntax' && (
          <div role="group" aria-label={t('Movement read as')}>
            {(['through', 'to'] as const).map((f) => <button key={f} type="button" aria-pressed={flow === f} onClick={() => setFlow(f)}>{t(f === 'through' ? 'Through' : 'To')}</button>)}
          </div>
        )}
        {ground === 'shade' && <label>{hour}:00<input type="range" aria-label={t('Hour of the day')} min={7} max={18} value={hour} onChange={(e) => setHour(Number(e.target.value))} /></label>}
      </div>
      <div className="split-grid embed-grid">
        <CompareMapPane
          state={{ id: 1, cityId: city.id, basemap: 'esri-imagery', date: '' }}
          cities={[city]} index={0} isPrimary canRemove={false} cooperative
          tokenAvailable={false} trafficOn={false} live={null} liveLoading={false}
          cityElement={over === 'image' ? (LANG === 'en' ? view.el : 'all') : null}
          ground={ground} over={over} flow={flow} minutes={minutes} hour={hour} weather="off" view3d={tilted}
          viewFor={(to, mpp) => fromGround(home(tiltRef.current, mpp), to.center)}
          onHome={(_, mpp) => jump(city, mpp)}
          onMap={(_, m) => { map.current = m }}
          onChange={nothing} onRemove={nothing} onExplore={nothing} onCity={nothing} sky={null} onPaneReadout={nothing}
        />
      </div>
      <p className="embed-credit">© OpenStreetMap contributors, Overture Maps, ESA WorldCover, OpenMapTiles. Imagery Esri, Maxar. <a href={SITE.url} target="_blank" rel="noopener">Dr Non's Cityhub™</a></p>
    </div>
  )
}
