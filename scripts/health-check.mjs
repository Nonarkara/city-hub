// Is the live site working, seen from outside? `npm run health`; CI runs it on a schedule.
// Addresses come from src/config/site.ts, so a fork checks its own.
import { readFileSync } from 'node:fs'

const site = readFileSync(new URL('../src/config/site.ts', import.meta.url), 'utf8')
const url = process.env.HEALTH_URL ?? site.match(/^\s*url:\s*'([^']+)'/m)[1]
const bundleRe = /\/assets\/index-[\w-]+\.js/

async function get(target, init = {}) {
  const res = await fetch(target, { signal: AbortSignal.timeout(45_000), ...init })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res
}

let proxy = ''
const fromSite = { headers: { Origin: url } }
const json = async (path, init) => (await get(path, init)).json()

// [name, required, check]. Required = the site is broken for a visitor without it.
// Optional = one outside source; reported, but it does not fail the run.
const CHECKS = [
  ['page and script', true, async () => {
    const script = (await (await get(url)).text()).match(bundleRe)?.[0]
    if (!script) throw new Error('page has no script')
    const res = await get(url + script)
    if (!res.headers.get('content-type')?.includes('javascript')) throw new Error('script is not served as script')
    // The proxy address is baked into the build; read it back from what visitors get.
    proxy = (await res.text()).match(/https:\/\/[\w-]+\.[\w-]+\.workers\.dev/)?.[0] ?? ''
    if (!proxy) throw new Error('build has no proxy address (VITE_PROXY_URL was not set)')
  }],
  ['embed page', true, async () => { await get(`${url}/embed?lang=th`) }],
  ['use page', true, async () => { if (!(await (await get(`${url}/use`)).text()).includes('Use Cityhub')) throw new Error('not the Use Cityhub page') }],
  ['Shanghai history', true, async () => { if (!(await (await get(`${url}/shanghai-lilong`)).text()).includes('How people lived there')) throw new Error('not the history page') }],
  ['city search', true, async () => {
    const r = await json(`${proxy}/nominatim?q=Lisbon`, fromSite)
    if (!r.results?.length) throw new Error('no result')
  }],
  // Ours: the function answers (400 = "no query given"). Theirs: the public map servers behind it.
  ['street data service', true, async () => {
    const res = await fetch(`${url}/api/overpass`, { signal: AbortSignal.timeout(45_000) })
    if (res.status !== 400) throw new Error(`HTTP ${res.status}`)
  }],
  ['street data (Overpass)', false, async () => {
    const data = '[out:json][timeout:25];node["amenity"="school"](13.745,100.53,13.755,100.54);out 1;'
    // The app itself waits 90 s for this.
    const r = await json(`${url}/api/overpass`, { method: 'POST', body: new URLSearchParams({ data }), signal: AbortSignal.timeout(90_000) })
    if (!Array.isArray(r.elements)) throw new Error('no elements')
  }],
  ['weather (Open-Meteo)', false, async () => { await json('https://api.open-meteo.com/v1/forecast?latitude=13.75&longitude=100.5&current=temperature_2m') }],
  ['air quality (WAQI)', false, async () => {
    const r = await json(`${proxy}/waqi/map/bounds/?latlng=13.5,100.3,14,100.9`, fromSite)
    if (r.status !== 'ok') throw new Error(r.data ?? r.status)
  }],
  ['air quality (PCD)', false, async () => { await json(`${proxy}/air4thai/getNewAQI_JSON.php?region=1`, fromSite) }],
  ['citizen reports (Traffy)', false, async () => { await json(`${proxy}/traffy/share/teamchadchart/search?offset=0&limit=1`, fromSite) }],
  ['canal gauges (BMA)', false, async () => { await json(`${proxy}/bma-canals`, fromSite) }],
  ['weather warnings (TMD)', false, async () => { await json(`${proxy}/tmd/WeatherForecast7Days/V2/?uid=api&ukey=api12345&format=json`, fromSite) }],
  ['disasters (GDACS)', false, async () => { await json(`${proxy}/gdacs/gdacsapi/api/events/geteventlist/SEARCH?eventlist=FL&alertlevel=Orange,Red`, fromSite) }],
  ['live buses (Warsaw)', false, async () => { await get(`${proxy}/fleet-warsaw`, fromSite) }],
]

let broken = 0
for (const [name, required, check] of CHECKS) {
  let error
  for (let attempt = 0; attempt < 2; attempt++) {
    try { await check(); error = undefined; break } catch (e) { error = e; await new Promise((r) => setTimeout(r, 5000)) }
  }
  if (error && required) broken++
  console.log(`${error ? (required ? 'FAIL' : 'warn') : 'ok  '}  ${name}${error ? `: ${error.message}` : ''}`)
}
console.log(broken ? `\n${url}: ${broken} required check(s) failed` : `\n${url}: working`)
process.exit(broken ? 1 : 0)
