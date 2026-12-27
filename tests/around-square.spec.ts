import { expect, test } from '@playwright/test'
import { STACK } from '../src/lib/layer-order'

// The re-stacking step once lifted the paper sheet over the new streets, which
// then drew nothing while every layer was "there".
test('the streets around the square lie on the paper and under the square', () => {
  const at = (id: string) => STACK.indexOf(id)
  for (const id of ['green', 'park', 'water', 'minor', 'major', 'rail', 'road-names', 'place-names'].map((k) => `ly-around-${k}`)) {
    expect(at(id), id).toBeGreaterThan(at('ly-form-sheet'))
    expect(at(id), id).toBeLessThan(at('ly-form-window'))
  }
  expect(at('ly-form-window')).toBeLessThan(at('ly-form-buildings'))
})
