import { expect, test } from '@playwright/test'
import { cloudSatellite } from '../src/data/sky'

test('each longitude gets the satellite that looks at it, or none', () => {
  expect(cloudSatellite(100.5)?.name).toBe('Himawari-9')
  expect(cloudSatellite(-70)?.name).toBe('GOES-East')
  expect(cloudSatellite(-122)?.name).toBe('GOES-West')
  expect(cloudSatellite(14.4)).toBeNull()
})
