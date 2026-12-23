import { expect, test } from '@playwright/test'
import { INSIGHTS } from '../src/config/insights'
import { useLayerStore } from '../src/store/layerStore'

const store = () => useLayerStore.getState()
const on = () => store().activeLayers.has('buildings-3d')

test('an insight preset leaves the 3D buildings as the reader had them', () => {
  expect(on()).toBe(true)
  for (const t of INSIGHTS) {
    store().setActiveLayers(new Set(t.layers))
    expect(on(), t.id).toBe(true)
    for (const id of t.layers) expect(store().activeLayers.has(id)).toBe(true)
  }
  store().toggleLayer('buildings-3d')
  store().setActiveLayers(new Set(['floods']))
  expect(on()).toBe(false)
  store().resetToDefaults()
  expect(on()).toBe(false)
  // A preset that needs them still gets them.
  store().setActiveLayers(new Set(['buildings-3d']))
  expect(on()).toBe(true)
})
