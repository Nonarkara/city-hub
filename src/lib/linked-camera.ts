/**
 * Two cities at one ground scale.
 *
 * Mercator zoom is not a scale: the same zoom level covers 40% more ground per
 * pixel in Bangkok (13.7°N) than in Kranj (46.2°N). Comparing form by eye needs
 * metres per pixel to match, so that is the quantity conserved here:
 *
 *   metresPerPixel(a) === metresPerPixel(b)
 *
 * and a pan of N metres in one city is a pan of N metres in the other.
 */
export type LngLat = [number, number]
export interface CameraView { center: LngLat; zoom: number; bearing: number; pitch: number }

const cos = (lat: number) => Math.cos((lat * Math.PI) / 180)

/** MapLibre's zoom 0 is one 512px tile around the equator. */
export function metresPerPixel(lat: number, zoom: number): number {
  return (40_075_016.686 * cos(lat)) / (512 * 2 ** zoom)
}

export function zoomForScale(lat: number, mpp: number): number {
  return Math.log2((40_075_016.686 * cos(lat)) / (512 * mpp))
}

/** What the reader is looking at, free of any one city: metres from the city's
 *  centre, metres per pixel, and the angle. Linked panes share exactly one of
 *  these and each works its own camera out from it. Copying cameras from pane to
 *  pane instead meant that whoever was mid-move, or had just changed city,
 *  passed on a wrong place. */
export interface GroundView { east: number; north: number; mpp: number; bearing: number; pitch: number }

const M_PER_DEG = 111_320
/** The widest scale any linked pane may show: zoom 3 at the equator. Set as each
 *  pane's own floor, so no city stops zooming out before the others. */
export const WIDEST_MPP = metresPerPixel(0, 3)
/** And the closest: about 15 cm a pixel, past the detail of the imagery. */
export const CLOSEST_MPP = metresPerPixel(0, 20)

export function toGround(view: CameraView, anchor: LngLat): GroundView {
  const [lng, lat] = view.center
  return {
    east: (lng - anchor[0]) * M_PER_DEG * cos(lat),
    north: (lat - anchor[1]) * M_PER_DEG,
    mpp: metresPerPixel(lat, view.zoom),
    bearing: view.bearing,
    pitch: view.pitch,
  }
}

export function fromGround(g: GroundView, anchor: LngLat): CameraView {
  // Mercator has no poles: a long pan north in Bangkok would put Tallinn past 90°.
  const lat = Math.max(-80, Math.min(80, anchor[1] + g.north / M_PER_DEG))
  return {
    center: [anchor[0] + g.east / (M_PER_DEG * cos(lat)), lat],
    zoom: zoomForScale(lat, g.mpp),
    bearing: g.bearing,
    pitch: g.pitch,
  }
}

/** The closest-in of the cities' own default scales, so no city is a smudge. */
export function finestScale(cities: Array<{ center: LngLat; zoom: number }>): number {
  return Math.min(...cities.map((c) => metresPerPixel(c.center[1], c.zoom)))
}
