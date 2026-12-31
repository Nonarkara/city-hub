/**
 * One city, one answer: does every site that shows our walking figures still say
 * what /data/walk.json says? `npm run check:walks`, and once a week .github/workflows/one-answer.yml.
 * Reads the first part of each live file, so nobody downloads whole models.
 */
const HUB = process.env.HEALTH_URL ?? 'https://hub.nonarkara.org'
const { places, measuredOn, release } = await (await fetch(`${HUB}/data/walk.json`, { signal: AbortSignal.timeout(45_000) })).json()

if (!(places?.length > 200)) throw new Error('walk.json lists too few places to check anything')
const wrong = []

// A typed city is measured on the newest street map; the listed ones are prepared. A newer map means measuring all again.
const listed = await (await fetch('https://overturemaps-extras-us-west-2.s3.amazonaws.com/?list-type=2&prefix=tiles/&delimiter=/', { signal: AbortSignal.timeout(45_000) })).text()
const newest = (listed.match(/\d{4}-\d{2}-\d{2}(?=\.\d)/g) ?? []).sort().at(-1)
if (newest !== release) wrong.push(`the street map has a new release (${newest}; ours is ${release}): npm run bake:walks, bake:places and bake:measures, then the copy scripts in SLIC and SCITI`)

/** The text of a page up to the first match of `until`. */
async function start(url, until) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 30_000)
  try {
    const res = await fetch(url, { signal: stop.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    let text = ''
    for await (const part of res.body.pipeThrough(new TextDecoderStream())) { text += part; if (until?.test(text)) break }
    if (until && !until.test(text)) throw new Error('no walking figure in the answer')
    return text
  } finally { clearTimeout(timer); stop.abort() }
}
const num = (text, re) => Number(text.match(re)?.[1] ?? NaN)

const SITES = {
  slic: { url: (id) => `https://slic.nonarkara.org/city-form/${id}.json`, until: /"measures":\{[^}]*\}/, read: (t) => ({ lat: num(t, /"lat":(-?[\d.]+)/), lng: num(t, /"lng":(-?[\d.]+)/), reach: num(t, /"reach10":([\d.]+)/), detour: num(t, /"detour":([\d.]+)/) }) },
  sciti: { url: (id) => `https://sciti.nonarkara.org/data/form/${id}.json`, until: /"reach":\[[^\]]*\]/, read: (t) => ({ lng: num(t, /"at":\[(-?[\d.]+)/), lat: num(t, /"at":\[-?[\d.]+,(-?[\d.]+)/), reach: Number(t.match(/"reach":\[([^\]]*)\]/)[1].split(',')[10]) }) },
}
const waiting = places.flatMap((p) => Object.keys(SITES).filter((site) => p[site]).map((site) => [p, site]))
const total = waiting.length
await Promise.all(Array.from({ length: 12 }, async () => {
  for (let next; (next = waiting.shift());) {
    const [p, site] = next, { url, until, read } = SITES[site], who = `${site} ${p[site]}`
    try {
      const said = read(await start(url(p[site]), until))
      if (!(Math.hypot(said.lat - p.lat, said.lng - p.lng) < 2e-5)) wrong.push(`${who}: centred on another point (${said.lat}, ${said.lng}), not ${p.place}`)
      else if (!(Math.abs(said.reach - p.reach[10]) <= 0.51)) wrong.push(`${who}: says ${said.reach}% in ten minutes, Cityhub says ${p.reach[10]}%`)
      else if (site === 'slic' && !(Math.abs(said.detour - p.detour) <= 0.006)) wrong.push(`${who}: says a detour of ${said.detour}, Cityhub says ${p.detour}`)
    } catch (error) { wrong.push(`${who}: ${error.message}`) }
  }
}))
// Pages that frame our own views carry only a point, so the point has to be ours.
for (const [page, point] of [
  ['https://axiom.nonarkara.org/', /\/embed\?at=(-?[\d.]+),(-?[\d.]+)/g],
  ['https://ascn.nonarkara.org/app.js', /^ {2}"[^"]+": \[(-?[\d.]+), (-?[\d.]+)\], \/\/ /gm], // its HUB_CENTRE list
]) {
  try {
    const framed = [...(await start(page)).matchAll(point)]
    if (!framed.length) wrong.push(`${page}: no framed view found, so nothing was checked`)
    for (const [, lat, lng] of framed) {
      if (!places.some((p) => p.lat === Number(lat) && p.lng === Number(lng))) wrong.push(`${page}: frames ${lat}, ${lng}, which is no named centre`)
    }
  } catch (error) { wrong.push(`${page}: ${error.message}`) }
}
console.log(wrong.length ? [...new Set(wrong)].join('\n') : `every site agrees: ${total} squares, walks measured ${measuredOn}`)
process.exit(wrong.length ? 1 : 0)
