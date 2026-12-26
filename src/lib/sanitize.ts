/**
 * Pure HTML, CSS color, and HTTP URL sanitizers for untrusted upstream feeds.
 * Zero dependencies; safe in browser, Worker, and Node unit tests.
 */

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Escape untrusted text before placing it inside HTML markup. */
export function escapeHtml(raw: unknown): string {
  return String(raw ?? '').replace(/[&<>"']/g, (ch) => HTML_ENTITIES[ch] ?? ch)
}

const SAFE_HEX = /^#[0-9a-fA-F]{3,8}$/
const SAFE_VAR = /^var\(--[a-z0-9-]+\)$/i

/** Allow only strict hex colors or CSS custom property references. */
export function safeCssColor(raw: unknown, fallback = '#f7f5ef'): string {
  const s = typeof raw === 'string' ? raw.trim() : ''
  if (SAFE_HEX.test(s) || SAFE_VAR.test(s)) return s
  return fallback
}

/**
 * Parse and validate an external HTTP(S) URL.
 * Rejects javascript:, data:, vbscript:, control characters, and malformed URLs.
 */
export function safeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return undefined
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined
    return parsed.href
  } catch {
    return undefined
  }
}
