type SlicPillarId = 'pressure' | 'viability' | 'capability' | 'community' | 'creative'

export interface CityHubSlicScore {
  cityId: string
  displayName: string
  country: string
  region: string
  pressureScore: number
  viabilityScore: number
  capabilityScore: number
  communityScore: number
  creativeScore: number
  slicScore: number
  coverageGrade?: string
  overallWeightedCoverage?: number
  globalRank: number
  regionalRank: number
  regionalTotal: number
}

export interface CityHubSlicSnapshot {
  version: string
  updatedAt: string
  globalTotal: number
  canonicalWeights: Record<SlicPillarId, number>
  cities: CityHubSlicScore[]
}

export const CITY_HUB_SLIC: CityHubSlicSnapshot = {
  version: 'v3.4.0',
  updatedAt: '2026-10-29T13:00:57.991Z',
  globalTotal: 158,
  canonicalWeights: {
    pressure: 25,
    viability: 22,
    capability: 18,
    community: 15,
    creative: 20,
  },
  cities: [
    {
      cityId: 'th-bangkok',
      displayName: 'Bangkok',
      country: 'Thailand',
      region: 'Southeast Asia',
      pressureScore: 42.6,
      viabilityScore: 76.6,
      capabilityScore: 68.2,
      communityScore: 68.4,
      creativeScore: 38.5,
      slicScore: 53.5,
      coverageGrade: 'A',
      overallWeightedCoverage: 0.95,
      globalRank: 66,
      regionalRank: 2,
      regionalTotal: 16,
    },
    {
      cityId: 'th-chiang-mai',
      displayName: 'Chiang Mai',
      country: 'Thailand',
      region: 'Southeast Asia',
      pressureScore: 51.9,
      viabilityScore: 49.7,
      capabilityScore: 62.2,
      communityScore: 46.7,
      creativeScore: 22.8,
      slicScore: 43.1,
      coverageGrade: 'A',
      overallWeightedCoverage: 0.9,
      globalRank: 107,
      regionalRank: 10,
      regionalTotal: 16,
    },
    {
      cityId: 'th-phuket',
      displayName: 'Phuket',
      country: 'Thailand',
      region: 'Southeast Asia',
      pressureScore: 46.9,
      viabilityScore: 68,
      capabilityScore: 62.2,
      communityScore: 46.7,
      creativeScore: 22.8,
      slicScore: 44.4,
      coverageGrade: 'A',
      overallWeightedCoverage: 0.9,
      globalRank: 102,
      regionalRank: 9,
      regionalTotal: 16,
    },
    {
      cityId: 'sg-singapore',
      displayName: 'Singapore',
      country: 'Singapore',
      region: 'Southeast Asia',
      pressureScore: 44.1,
      viabilityScore: 90.4,
      capabilityScore: 94.1,
      communityScore: 47.4,
      creativeScore: 73.3,
      slicScore: 63.3,
      coverageGrade: 'A',
      overallWeightedCoverage: 0.91,
      globalRank: 33,
      regionalRank: 1,
      regionalTotal: 16,
    },
    {
      cityId: 'my-kuching',
      displayName: 'Kuching',
      country: 'Malaysia',
      region: 'Southeast Asia',
      pressureScore: 65.7,
      viabilityScore: 72,
      capabilityScore: 49.1,
      communityScore: 43.8,
      creativeScore: 31.5,
      slicScore: 49.8,
      coverageGrade: 'A',
      overallWeightedCoverage: 0.95,
      globalRank: 75,
      regionalRank: 5,
      regionalTotal: 16,
    },
  ],
}
