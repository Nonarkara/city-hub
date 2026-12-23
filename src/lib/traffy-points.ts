/** Reports as map points. A report whose own coordinates are missing or outside
 *  greater Bangkok gets no pin. The district is the one its address names. */
export function reportsToGeoJSON(reports: Array<Record<string, unknown>>): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: reports.flatMap((r) => {
      const [lng, lat] = Array.isArray(r.coords) ? r.coords.map(Number) : []
      if (!(lng > 100.3 && lng < 100.95 && lat > 13.45 && lat < 14.05)) return []
      const address = String(r.address ?? '')
      const description = String(r.description ?? '').replace(/\s+/g, ' ').trim()
      return [{
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [lng, lat] },
        properties: {
          ticket_id: String(r.ticket_id ?? ''),
          state: String(r.state ?? ''),
          address,
          district: /เขต([^\s,()]+)/.exec(address)?.[1] ?? '',
          timestamp: String(r.timestamp ?? ''),
          description,
          // The feed no longer says what kind of problem it is; show the
          // reporter's own words where the category used to be.
          type: description.length > 90 ? `${[...description].slice(0, 90).join('')}…` : description,
          color: '#9e9e9e',
        },
      }]
    }),
  }
}
