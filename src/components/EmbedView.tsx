/** One city, the hub's own map pane, and the buttons to change what it shows. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { CompareMapPane } from './SplitCompare'
import { parseEmbed } from '../lib/embed'
import { fromGround } from '../lib/linked-camera'
import { MAX_MINUTES } from '../data/city-walk'
import type { Flow, Ground, Structure } from '../lib/form-layers'
import type { CityConfig } from '../config/cities'

const GROUNDS: Array<[Ground | null, string]> = [[null, 'Satellite'], ['figure', 'Figure-ground'], ['green', 'Green'], ['shade', 'Sun']]
const ON_TOP: Array<[Structure, string]> = [['move', 'Walking'], ['image', 'City image'], ['syntax', 'Space syntax']]

const angle = (tilted: boolean) => (tilted ? { bearing: 20, pitch: 60 } : { bearing: 0, pitch: 0 })
const home = (tilted: boolean, mpp = tilted ? 2.5 : 4) => ({ east: 0, north: 0, mpp, ...angle(tilted) })
const nothing = () => {}

export default function EmbedView() {
  const asked = useMemo(() => parseEmbed(location.search), [])
  if (!asked) return (
    <p className="embed-help">Say where: <code>/embed?at=46.2389,14.3556&amp;name=Kranj</code> (latitude, longitude).</p>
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
  const jump = (to: CityConfig, mpp?: number) => map.current?.jumpTo(fromGround(home(tiltRef.current, mpp), to.center))

  useEffect(() => { document.title = `${city.name} · Dr Non's Cityhub™` }, [city.name])
  useEffect(() => { map.current?.easeTo({ ...angle(tilted), duration: 500 }) }, [tilted])

  return (
    <div className="split-compare embed">
      <div className="embed-bar" role="toolbar" aria-label={`Views of ${city.name}`}>
        <div role="group" aria-label="Ground">
          {GROUNDS.filter(([g]) => g !== 'shade' || city.timezone).map(([g, label]) => (
            <button key={label} type="button" aria-pressed={ground === g} onClick={() => setGround(g)}>{label}</button>
          ))}
        </div>
        <div role="group" aria-label="On top">
          {ON_TOP.map(([o, label]) => (
            <button key={o} type="button" aria-pressed={over === o} onClick={() => setOver(over === o ? null : o)}>{label}</button>
          ))}
          <button type="button" aria-pressed={tilted} onClick={() => setTilted(!tilted)}>3D</button>
        </div>
        {over === 'move' && <label>{minutes} min<input type="range" aria-label="Minutes of walking" min={1} max={MAX_MINUTES} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></label>}
        {over === 'syntax' && (
          <div role="group" aria-label="Movement read as">
            {(['through', 'to'] as const).map((f) => <button key={f} type="button" aria-pressed={flow === f} onClick={() => setFlow(f)}>{f === 'through' ? 'Through' : 'To'}</button>)}
          </div>
        )}
        {ground === 'shade' && <label>{hour}:00<input type="range" aria-label="Hour of the day" min={7} max={18} value={hour} onChange={(e) => setHour(Number(e.target.value))} /></label>}
      </div>
      <div className="split-grid embed-grid">
        <CompareMapPane
          state={{ id: 1, cityId: city.id, basemap: 'esri-imagery', date: '' }}
          cities={[city]} index={0} isPrimary canRemove={false} cooperative
          tokenAvailable={false} trafficOn={false} live={null} liveLoading={false}
          cityElement={over === 'image' ? view.el : null}
          ground={ground} over={over} flow={flow} minutes={minutes} hour={hour} weather="off" view3d={tilted}
          viewFor={(to, mpp) => fromGround(home(tiltRef.current, mpp), to.center)}
          onHome={(_, mpp) => jump(city, mpp)}
          onMap={(_, m) => { map.current = m }}
          onChange={nothing} onRemove={nothing} onExplore={nothing} onCity={nothing} sky={null} onPaneReadout={nothing}
        />
      </div>
      <p className="embed-credit">© OpenStreetMap contributors, Overture Maps, ESA WorldCover, OpenMapTiles. Imagery Esri, Maxar. <a href="https://hub.nonarkara.org/" target="_blank" rel="noopener">Dr Non's Cityhub™</a></p>
    </div>
  )
}
