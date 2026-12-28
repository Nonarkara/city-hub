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
const MAX_RAW_BODY_BYTES = 32_768
const ERROR_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
}

async function readBoundedText(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > MAX_RAW_BODY_BYTES) return null
  const reader = request.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_RAW_BODY_BYTES) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const buf = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    buf.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder('utf-8').decode(buf)
}

async function readFormData(request: Request): Promise<string | null> {
  const raw = await readBoundedText(request)
  if (raw === null) return null
  const type = request.headers.get('content-type') ?? ''
  if (type.includes('application/x-www-form-urlencoded')) {
    return new URLSearchParams(raw).get('data') ?? ''
  }
  return raw
}

export async function onRequestPost(context: { request: Request; waitUntil(p: Promise<unknown>): void }): Promise<Response> {
  const body = await readFormData(context.request)
  if (body === null) {
    return Response.json({ error: 'Query is too long.' }, { status: 413, headers: ERROR_HEADERS })
  }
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