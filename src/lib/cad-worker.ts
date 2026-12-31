import { buildPlaceDxf, type VerticalMode } from './cad-export'
import type { CityCooked } from './cooked-export'
import type { PlaceTerrain } from './terrain-load'

export interface CadWorkerRequest {
  cooked: CityCooked
  mode: VerticalMode
  terrain: PlaceTerrain | null
  exportedOn: string
  includeContours: boolean
}

self.onmessage = (event: MessageEvent<CadWorkerRequest>) => {
  const { cooked, mode, terrain, exportedOn, includeContours } = event.data
  self.postMessage(buildPlaceDxf(cooked, { mode, terrain, exportedOn, includeContours }))
}
