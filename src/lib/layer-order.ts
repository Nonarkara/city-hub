/**
 * What lies on what, in one place. Ground first, then the structure read off it,
 * then the city standing up, then what is moving, then the names. The two groups
 * in the Compare bar are the first two of these, in the same order.
 *
 * Each part of the app adds its own layers when its data arrives, so the order
 * they are added in means nothing: `arrange` puts them right afterwards.
 */
import type { Map as MapLibreMap } from 'maplibre-gl'

/** Bottom to top. */
export const STACK = [
  // 1. Ground: one at a time, over the photo.
  'ly-form-sheet',
  // The city around the measured square, then the square's own paper laid over it.
  'ly-around-green', 'ly-around-park', 'ly-around-water', 'ly-around-minor', 'ly-around-major', 'ly-around-rail', 'ly-around-road-names', 'ly-around-place-names', 'ly-form-window',
  'ly-form-water', 'ly-form-cover', 'ly-form-buildings', 'ly-form-shade', 'ly-form-roofs', 'ly-form-frame',
  'ly-form-contours', 'ly-form-contours-index', 'ly-form-contour-labels',
  // 2. Structure on the ground: areas, then lines, main streets last.
  'lynch-districts', 'city-image-context', 'lynch-edges-casing', 'lynch-edges', 'lynch-paths-casing', 'lynch-paths',
  'city-image-casing', 'city-image-lines', 'city-image-barrier', 'city-image-detached',
  'ly-form-rails', 'ly-form-syntax', 'ly-form-streets', 'ly-form-gain', 'ly-form-ring', 'ly-form-link',
  // 3. The city standing up.
  'ly-city-3d-flat', 'ly-city-3d-outline', 'ly-city-3d',
  // 4. Points, which a tower must not hide.
  'city-image-crossings', 'city-image-junctions', 'city-image-junctions-busy', 'city-image-node-verdict', 'city-image-points',
  'lynch-nodes', 'lynch-landmarks', 'ly-form-stops', 'ly-form-start',
  // 5. What is moving now.
  'ly-form-trails', 'ly-form-fleet',
  // 6. Names. The moving traces and the weather are drawn in front of all of it.
  'ly-road-names', 'ly-water-names', 'ly-place-names', 'lynch-names', 'lynch-areas',
]

/** Which layers must move, given the order they are in now. None when it is right. */
export function outOfOrder(now: string[]): string[] {
  const have = STACK.filter((id) => now.includes(id))
  return now.filter((id) => STACK.includes(id)).join() === have.join() ? [] : have
}

export function arrange(map: MapLibreMap) {
  for (const id of outOfOrder(map.getLayersOrder())) map.moveLayer(id)
}
