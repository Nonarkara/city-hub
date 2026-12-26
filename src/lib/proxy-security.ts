/**
 * Pure security helpers for the City Hub Cloudflare Worker proxy.
 * Kept free of Cloudflare runtime globals so unit tests can import directly.
 */

const ALLOWED_ORIGINS = new Set([
  'https://hub.nonarkara.org',
  'https://city-hub.pages.dev',
  'https://city.nonarkara.org',
  'https://unl-city-hub.pages.dev',
  'https://unl.nonarkara.org',
])

export function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false
  if (ALLOWED_ORIGINS.has(origin)) return true
  if (/^https:\/\/[a-f0-9]+\.(city-hub|unl-city-hub)\.pages\.dev$/.test(origin)) return true
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true
  return false
}

/**
 * Resolve a proxied upstream URL without allowing path traversal, authority
 * injection, or origin escape. Returns null on any suspicious input.
 */
export function resolveUpstreamUrl(
  targetOrigin: string,
  rawSubpath: string,
  search: string,
  exactOrPost: boolean,
): URL | null {
  let base: URL
  try {
    base = new URL(targetOrigin)
  } catch {
    return null
  }
  if (exactOrPost) return base

  const subpath = rawSubpath.replace(/^\/+/, '')
  if (subpath) {
    // Reject traversal tokens, encoded dots, backslashes, authority injection, and control chars.
    if (
      subpath.includes('..') ||
      /%2e/i.test(subpath) ||
      subpath.includes('\\') ||
      subpath.includes('@') ||
      /[\u0000-\u001F\u007F]/.test(subpath)
    ) {
      return null
    }
  }

  let upstream: URL
  try {
    const baseStr = targetOrigin.replace(/\/+$/, '')
    upstream = new URL((subpath ? `${baseStr}/${subpath}` : targetOrigin) + search)
  } catch {
    return null
  }

  if (upstream.origin !== base.origin) return null
  const basePath = base.pathname.replace(/\/+$/, '')
  if (basePath && upstream.pathname !== basePath && !upstream.pathname.startsWith(`${basePath}/`)) {
    return null
  }
  return upstream
}

/**
 * Never reflect executable HTML/XHTML/SVG content types from data proxies
 * (prevents reflected XSS through upstream error pages or hostile payloads).
 */
export function sanitizeProxyContentType(raw: string | null): string {
  if (!raw) return 'application/octet-stream'
  const lower = raw.toLowerCase()
  if (
    lower.includes('text/html') ||
    lower.includes('application/xhtml+xml') ||
    lower.includes('image/svg+xml')
  ) {
    return 'text/plain; charset=utf-8'
  }
  return raw
}

export function validateNarrateInput(body: {
  question?: unknown
  context?: unknown
}): { ok: true; question: string } | { ok: false; status: number; error: string } {
  const question = typeof body.question === 'string' ? body.question.trim() : ''
  if (!question) {
    return { ok: false, status: 400, error: 'Missing question' }
  }
  if (question.length > 500) {
    return { ok: false, status: 413, error: 'question too long (max 500 chars)' }
  }
  if (JSON.stringify(body.context ?? null).length > 8 * 1024) {
    return { ok: false, status: 413, error: 'context too large (max 8 KB)' }
  }
  return { ok: true, question }
}

export function validateForecastDomain(domain: unknown): string {
  const fallback = 'hourly PM2.5 concentration in Bangkok (µg/m³)'
  if (typeof domain !== 'string') return fallback
  const cleaned = domain.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 200)
  return cleaned || fallback
}

export const SECURITY_RESPONSE_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}
