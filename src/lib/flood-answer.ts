/** A flood layer's reply, or an error if it is not one. GISTDA reports its own
 *  failures as JSON without a feature list; counting that as zero floods put
 *  "ALL CLEAR" on screen while the service was down (23 December 2026). */
export function floodAnswer(reply: unknown): GeoJSON.FeatureCollection {
  if (!Array.isArray((reply as { features?: unknown } | null)?.features)) throw new Error('GISTDA flood layer did not answer')
  return reply as GeoJSON.FeatureCollection
}
