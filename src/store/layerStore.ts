import { create } from 'zustand'
import type { LayerSpec } from '../config/bangkok-layers'
import { BANGKOK_LAYERS } from '../config/bangkok-layers'

interface LayerStore {
  activeLayers: Set<string>
  layerSpecs: LayerSpec[]

  toggleLayer: (id: string) => void
  setActiveLayers: (layers: Set<string>) => void
  setLayerSpecs: (specs: LayerSpec[]) => void
  resetToDefaults: () => void
}

const DEFAULT_ACTIVE = new Set(
  BANGKOK_LAYERS.filter((l) => l.defaultOn && l.status === 'live').map((l) => l.id),
)

/** The 3D buildings belong to the city, not to a topic. A preset may ask for them,
 *  but swapping topics never takes away, or brings back, what the reader chose. */
const BUILDINGS = 'buildings-3d'

export const useLayerStore = create<LayerStore>()((set) => ({
  activeLayers: DEFAULT_ACTIVE,
  layerSpecs: BANGKOK_LAYERS,

  toggleLayer: (id) =>
    set((state) => {
      const next = new Set(state.activeLayers)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return { activeLayers: next }
    }),

  setActiveLayers: (layers) =>
    set((state) => ({ activeLayers: state.activeLayers.has(BUILDINGS) ? new Set([...layers, BUILDINGS]) : layers })),

  setLayerSpecs: (specs) => set({ layerSpecs: specs }),

  resetToDefaults: () =>
    set((state) => ({
      activeLayers: new Set([...DEFAULT_ACTIVE].filter((id) => id !== BUILDINGS || state.activeLayers.has(BUILDINGS))),
    })),
}))
