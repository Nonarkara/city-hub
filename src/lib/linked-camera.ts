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

/** The view of `to`'s city that matches `view` of `from`'s city. */
export function linkView(view: CameraView, from: LngLat, to: LngLat): CameraView {
  const north = view.center[1] - from[1]
  const east = (view.center[0] - from[0]) * cos(view.center[1])
  const lat = to[1] + north
  return {
    center: [to[0] + east / cos(lat), lat],
    zoom: zoomForScale(lat, metresPerPixel(view.center[1], view.zoom)),
    bearing: view.bearing,
    pitch: view.pitch,
  }
}

/** The closest-in of the cities' own default scales, so no city is a smudge. */
export function finestScale(cities: Array<{ center: LngLat; zoom: number }>): number {
  return Math.min(...cities.map((c) => metresPerPixel(c.center[1], c.zoom)))
}
