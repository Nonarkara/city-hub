/**
 * Weather and air readings ask here (river flow has its own server and callers). Open-Meteo counts requests per visitor:
 * places asked about in the same moment go in one request, and after a refusal
 * (429) nobody asks again until the rest is over.
 */
import { timeoutSignal } from './request-timeout'

const rest = new Map<string, number>()
/** Most places in one request; the address has to stay short enough to send. */
const MOST = 50

export async function openMeteo(url: string): Promise<unknown> {
  const { host } = new URL(url)
  if (Date.now() < (rest.get(host) ?? 0)) throw new Error('Open-Meteo 429: resting after a refusal')
  const res = await fetch(url, { signal: timeoutSignal(15_000) })
  if (res.status === 429) {
    // It says which limit was met: "Minutely API request limit exceeded…"
    const reason = await res.text().catch(() => '')
    rest.set(host, Date.now() + (/minutely/i.test(reason) ? 60_000 : 10 * 60_000))
  }
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`)
  return res.json()
}

type Ask = { lat: number; lng: number; timezone: string; resolve: (v: unknown) => void; reject: (e: unknown) => void }
const waiting = new Map<string, Ask[]>()

async function send(base: string, asks: Ask[]) {
  const list = (pick: (a: Ask) => string | number) => asks.map(pick).join(',')
  try {
    const body = await openMeteo(`${base}&latitude=${list((a) => a.lat)}&longitude=${list((a) => a.lng)}&timezone=${encodeURIComponent(list((a) => a.timezone))}`)
    // One place comes back as itself, several as a list in the order asked.
    const each = asks.length === 1 ? [body] : body
    if (!Array.isArray(each) || each.length !== asks.length) throw new Error('Open-Meteo answered for other places than were asked')
    asks.forEach((a, i) => a.resolve(each[i]))
  } catch (err) { for (const a of asks) a.reject(err) }
}

/** The reading for one place, sent together with every other place asked for now. */
export function openMeteoAt(base: string, lat: number, lng: number, timezone: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const asks = waiting.get(base) ?? []
    if (!asks.length) {
      waiting.set(base, asks)
      setTimeout(() => {
        waiting.delete(base)
        for (let i = 0; i < asks.length; i += MOST) void send(base, asks.slice(i, i + MOST))
      }, 20)
    }
    asks.push({ lat, lng, timezone, resolve, reject })
  })
}
