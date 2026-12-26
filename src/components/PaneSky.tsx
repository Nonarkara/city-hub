/** One map's share of the sky layer: the picture, where the city is under it,
 *  and a line saying what it is and when. */
import { useEffect, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { fetchSky, SKIES, type Sky, type SkyFrame } from '../data/sky'

const PARTS = ['sky', 'sky-here']
const clear = (map: MapLibreMap) => {
  for (const id of PARTS) {
    if (map.getLayer(id)) map.removeLayer(id)
    if (map.getSource(id)) map.removeSource(id)
  }
}

export function PaneSky({ map, sky, center }: { map: React.RefObject<MapLibreMap | null>; sky: Sky; center: [number, number] }) {
  const [lng, lat] = center
  const key = `${sky} ${lng}`
  const [read, setRead] = useState<{ key: string; frame: SkyFrame | null | 'failed' }>()
  const frame = read?.key === key ? read.frame : undefined
  /** The time was read but the pictures did not arrive: a bare map again. */
  const [broken, setBroken] = useState('')

  useEffect(() => {
    let live = true
    const load = () => fetchSky(sky, lng).then(
      (next) => { if (live) setRead({ key: `${sky} ${lng}`, frame: next }) },
      () => { if (live) setRead({ key: `${sky} ${lng}`, frame: 'failed' }) },
    )
    load()
    const timer = setInterval(load, 10 * 60_000)
    return () => { live = false; clearInterval(timer) }
  }, [sky, lng])

  useEffect(() => {
    const m = map.current
    if (!m) return
    const draw = () => {
      try {
        if (frame && frame !== 'failed' && !m.getSource('sky')) {
          m.addSource('sky', { type: 'raster', tiles: [frame.tiles], tileSize: 256, maxzoom: frame.maxzoom, attribution: frame.credit })
          m.addLayer({ id: 'sky', type: 'raster', source: 'sky', paint: { 'raster-opacity': frame.opacity } }, m.getLayer('labels') ? 'labels' : undefined)
        }
        if (!m.getSource('sky-here')) {
          m.addSource('sky-here', { type: 'geojson', data: { type: 'Point', coordinates: [lng, lat] } })
          m.addLayer({ id: 'sky-here', type: 'circle', source: 'sky-here', paint: { 'circle-radius': 5, 'circle-color': '#f99d1b', 'circle-stroke-width': 2, 'circle-stroke-color': '#04060b' } })
        }
      } catch { /* style mid-swap: the next `styledata` calls again */ }
    }
    const failed = (e: object) => {
      if ((e as { sourceId?: string }).sourceId === 'sky' && frame && frame !== 'failed') setBroken(frame.tiles)
    }
    m.on('error', failed)
    m.on('styledata', draw)
    m.once('idle', draw)
    draw()
    return () => { m.off('error', failed); m.off('styledata', draw); m.off('idle', draw); try { clear(m) } catch { /* the map is gone */ } }
  }, [map, frame, lng, lat])

  const about = SKIES.find((s) => s.id === sky)!
  const when = frame && frame !== 'failed' && new Date(frame.time).toLocaleString('en-GB', sky === 'haze'
    ? { day: 'numeric', month: 'short', timeZone: 'UTC' }
    : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  return (
    <p className="split-pane-sky" role="status">
      {frame === undefined ? `Reading ${about.label.toLowerCase()}…`
        : frame === 'failed' ? `${about.label}: the source did not answer. This is not a clear sky.`
          : frame && frame.tiles === broken ? `${frame.name}: the picture did not load. This is not a clear sky.`
          : frame === null ? 'NASA publishes no live cloud picture of this part of the world. This is not a clear sky.'
            : <><b>{frame.name}</b> · {when}{sky === 'haze' ? '' : ' your time'}.<span> {about.reading}</span><small> Blank is not clear.</small></>}
    </p>
  )
}
