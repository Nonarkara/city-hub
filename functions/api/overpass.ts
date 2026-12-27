/**
 * Cloudflare Pages function: POST /api/overpass
 *
 * Proxies Overpass so the identifying User-Agent survives. Browsers cannot set
 * User-Agent (it is a forbidden header name), and the public mirrors reject a
 * browser UA with 406 / rate-limit it with 429. Nominatim already runs this
 * way; this is the same arrangement for the Lynch city-image query.
 *
 * POST body is `data=<query>` (form-encoded) or a raw text body, matching the
 * Overpass API's own convention.
 */
import { handleOverpassRequest } from '../../src/lib/osm/overpass-http'

const MAX_BODY_CHARS = 16_000

async function readFormData(request: Request): Promise<string> {
  const type = request.headers.get('content-type') ?? ''
  if (type.includes('application/x-www-form-urlencoded')) {
    const raw = await request.text()
    return new URLSearchParams(raw).get('data') ?? ''
  }
  return request.text()
}

export async function onRequestPost(context: { request: Request; waitUntil(p: Promise<unknown>): void }): Promise<Response> {
  const body = await readFormData(context.request)
  const query = body.length > MAX_BODY_CHARS ? body.slice(0, MAX_BODY_CHARS + 1) : body
  // One visitor's slow answer serves the next for a day (a POST is never cached by itself).
  const edge = (globalThis.caches as unknown as { default?: Cache } | undefined)?.default
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(query))), (b) => b.toString(16).padStart(2, '0')).join('')
  const key = new Request(new URL(`/api/overpass?q=${hash}`, context.request.url))
  const hit = await edge?.match(key)
  if (hit) return hit
  const res = await handleOverpassRequest(context.request, { readBody: async () => query })
  if (res.ok && edge) context.waitUntil(edge.put(key, res.clone()))
  return res
}

/** GET is supported so the endpoint is inspectable from a browser or curl. */
export function onRequestGet(context: { request: Request }): Promise<Response> {
  return handleOverpassRequest(context.request)
}