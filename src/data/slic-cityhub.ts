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
  updatedAt: '2026-12-26T19:13:55.115Z',
  globalTotal: 159,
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
      pressureScore: 46.4,
      viabilityScore: 52.2,
      capabilityScore: 62.5,
      communityScore: 55.6,
      creativeScore: 21.7,
      slicScore: 43,
      coverageGrade: 'A',
      overallWeightedCoverage: 0.87,
      globalRank: 103,
      regionalRank: 7,
      regionalTotal: 16,
    },
    {
      cityId: 'th-chiang-mai',
      displayName: 'Chiang Mai',
      country: 'Thailand',
      region: 'Southeast Asia',
      pressureScore: 49.3,
      viabilityScore: 42.3,
      capabilityScore: 62.5,
      communityScore: 49.8,
      creativeScore: 21.7,
      slicScore: 40.8,
      coverageGrade: 'A',
      overallWeightedCoverage: 0.87,
      globalRank: 110,
      regionalRank: 9,
      regionalTotal: 16,
    },
    {
      cityId: 'th-phuket',
      displayName: 'Phuket',
      country: 'Thailand',
      region: 'Southeast Asia',
      pressureScore: 47.2,
      viabilityScore: 54.1,
      capabilityScore: 62.5,
      communityScore: 46.2,
      creativeScore: 21.7,
      slicScore: 42.3,
      coverageGrade: 'A',
      overallWeightedCoverage: 0.87,
      globalRank: 107,
      regionalRank: 8,
      regionalTotal: 16,
    },
    {
      cityId: 'sg-singapore',
      displayName: 'Singapore',
      country: 'Singapore',
      region: 'Southeast Asia',
      pressureScore: 31.5,
      viabilityScore: 89.5,
      capabilityScore: 93.8,
      communityScore: 56.8,
      creativeScore: 72.9,
      slicScore: 59,
      coverageGrade: 'A',
      overallWeightedCoverage: 0.96,
      globalRank: 61,
      regionalRank: 1,
      regionalTotal: 16,
    },
    {
      cityId: 'my-kuching',
      displayName: 'Kuching',
      country: 'Malaysia',
      region: 'Southeast Asia',
      pressureScore: 76.1,
      viabilityScore: 80.2,
      capabilityScore: 50.9,
      communityScore: 38.2,
      creativeScore: 33.9,
      slicScore: 51.9,
      coverageGrade: 'A',
      overallWeightedCoverage: 0.95,
      globalRank: 84,
      regionalRank: 5,
      regionalTotal: 16,
    },
  ],
}
