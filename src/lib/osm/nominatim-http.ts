/**
 * HTTP adapter for the server-side Nominatim client.
 * Shared by the Cloudflare Worker, the Pages function, and the Vite dev server.
 */
import { CITY_SEARCH_UNAVAILABLE } from './messages'
import { nominatimUpstream } from './nominatim-upstream'

export { CITY_SEARCH_UNAVAILABLE }

const JSON_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
}

export async function handleNominatimRequest(url: URL): Promise<Response> {
  const query = url.searchParams.get('q') ?? ''
  if (query.trim().length > 200) {
    return Response.json({ error: 'Query is too long.' }, { status: 400, headers: { ...JSON_SECURITY_HEADERS, 'Cache-Control': 'no-store' } })
  }
  if (query.trim().length < 2) {
    return Response.json({ results: [] }, { headers: JSON_SECURITY_HEADERS })
  }
  try {
    const results = await nominatimUpstream().search(query)
    return Response.json(
      { results },
      { headers: { ...JSON_SECURITY_HEADERS, 'Cache-Control': 'public, max-age=86400' } },
    )
  } catch (err) {
    console.error('[nominatim] upstream failed', err)
    return Response.json({ error: CITY_SEARCH_UNAVAILABLE }, { status: 503, headers: { ...JSON_SECURITY_HEADERS, 'Cache-Control': 'no-store' } })
  }
}
