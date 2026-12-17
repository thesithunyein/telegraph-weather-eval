// Builds WEATHER_FORECAST_VERIFY_GENERAL evaluation material (preference pairs)
// from real archived day-ahead forecasts and reanalysis observations.
//
//   node build.mjs            fetch real data (needs internet), write out/rows.jsonl
//   node build.mjs --mock     offline test with fake data (out/mock-rows.jsonl, never upload)
import fs from 'node:fs'
import path from 'node:path'
import { cities } from './cities.mjs'

const INTENT = 'WEATHER_FORECAST_VERIFY_GENERAL'
const START = '2024-02-01'
const END = '2025-10-31'
const MOCK = process.argv.includes('--mock')
const DIR = process.cwd()
const CACHE = path.join(DIR, 'cache')
const OUT = path.join(DIR, 'out')
const SIMILARITY_LIMIT = 0.78 // server rejects prompts >= 85% similar; keep a safety margin
fs.mkdirSync(CACHE, { recursive: true })
fs.mkdirSync(OUT, { recursive: true })

// ---------- data ----------
const forecastUrl = (lat, lon, start = START, end = END) => 'https://previous-runs-api.open-meteo.com/v1/forecast?' + new URLSearchParams({
  latitude: lat, longitude: lon, start_date: start, end_date: end, timezone: 'auto',
  hourly: 'precipitation_previous_day1,temperature_2m_previous_day1',
})
const observedUrl = (lat, lon, start = START, end = END) => 'https://archive-api.open-meteo.com/v1/archive?' + new URLSearchParams({
  latitude: lat, longitude: lon, start_date: start, end_date: end, timezone: 'auto',
  hourly: 'precipitation,temperature_2m',
})

async function getJson(url, file) {
  const cached = path.join(CACHE, file)
  if (fs.existsSync(cached)) return JSON.parse(fs.readFileSync(cached, 'utf8'))
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) })
      if (res.ok) {
        const json = await res.json()
        fs.writeFileSync(cached, JSON.stringify(json))
        return json
      }
      console.warn(`\n  HTTP ${res.status} for ${file}, retry ${attempt}/6`)
    } catch (error) {
      console.warn(`\n  connection problem for ${file} (${error.cause?.code || error.name}), retry ${attempt}/6`)
    }
    await new Promise(r => setTimeout(r, 4000 * attempt))
  }
  throw new Error('Could not download ' + url + '\nCheck your internet, then run node build.mjs again (finished parts are saved).')
}

// Download in 3-month pieces (smaller requests survive weak connections) and join them.
async function getRange(makeUrl, lat, lon, file) {
  const merged = { hourly: {} }
  for (let s = new Date(START + 'T00:00Z'); s <= new Date(END + 'T00:00Z');) {
    const e = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 3, 0))
    const from = s.toISOString().slice(0, 10), to = (e > new Date(END + 'T00:00Z') ? new Date(END + 'T00:00Z') : e).toISOString().slice(0, 10)
    const part = await getJson(makeUrl(lat, lon, from, to), `${file}.${from}.json`)
    for (const [k, v] of Object.entries(part.hourly || {})) merged.hourly[k] = (merged.hourly[k] || []).concat(v)
    s = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 3, 1))
    await new Promise(r => setTimeout(r, 300))
  }
  return merged
}

// Fake hourly data, only for testing the pipeline offline.
function mockHourly(seed, forecast) {
  const rnd = rng(seed)
  const time = [], precip = [], temp = []
  for (let d = new Date(START + 'T00:00Z'); d <= new Date(END + 'T23:00Z'); d = new Date(d.getTime() + 3600e3)) {
    time.push(d.toISOString().slice(0, 16))
    const day = Math.floor(d.getTime() / 86400e3)
    const wet = rng(seed + day)() < 0.35
    precip.push(wet ? +(rnd() * 4).toFixed(1) : 0)
    temp.push(+(24 + 6 * Math.sin((d.getUTCHours() - 9) / 24 * 2 * Math.PI) + (forecast ? rnd() * 3 - 1.5 : 0)).toFixed(1))
  }
  return forecast
    ? { hourly: { time, precipitation_previous_day1: precip.map(v => +(v * (0.5 + rnd())).toFixed(1)), temperature_2m_previous_day1: temp } }
    : { hourly: { time, precipitation: precip, temperature_2m: temp } }
}

// Group hourly values into complete local days.
function daily(times, precip, temp) {
  const days = new Map()
  times.forEach((t, i) => {
    const key = t.slice(0, 10)
    if (!days.has(key)) days.set(key, { p: [], t: [] })
    days.get(key).p.push(precip[i]); days.get(key).t.push(temp[i])
  })
  const out = new Map()
  for (const [date, v] of days) {
    if (v.p.length !== 24 || v.p.some(x => x == null) || v.t.some(x => x == null)) continue
    out.set(date, {
      rain: round(v.p.reduce((a, b) => a + b, 0), 1),
      tmax: round(Math.max(...v.t), 1),
      tmin: round(Math.min(...v.t), 1),
    })
  }
  return out
}

// ---------- helpers ----------
function rng(seed) { // mulberry32
  let a = typeof seed === 'number' ? seed : [...String(seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0, 7)
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
}
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d
const fmt = x => x.toFixed(1)
const pick = (r, list) => list[Math.floor(r() * list.length)]
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
function human(iso) { const d = new Date(iso + 'T12:00Z'); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` }
function dateText(r, iso) {
  const d = new Date(iso + 'T12:00Z'), day = d.getUTCDate(), m = MONTHS[d.getUTCMonth()], y = d.getUTCFullYear()
  return pick(r, [iso, `${day} ${m} ${y}`, `${m} ${day}, ${y}`, `${WEEKDAYS[d.getUTCDay()]} ${day} ${m} ${y}`, `${m.slice(0, 3)} ${day} ${y}`])
}
function band(mm) { return mm < 1 ? 'dry' : mm < 10 ? 'light' : mm < 30 ? 'moderate' : 'heavy' }
const BAND_RULES = [
  'dry under 1 mm, light 1 to under 10 mm, moderate 10 to under 30 mm, heavy 30 mm or more',
  '<1 mm dry, 1–<10 light, 10–<30 moderate, ≥30 heavy',
  'bands with cut-offs at 1, 10 and 30 mm (dry / light / moderate / heavy)',
  'the same category — dry (below 1 mm), light (below 10), moderate (below 30) or heavy',
  'four classes split at 1 mm, 10 mm and 30 mm',
]
const TOLS = ['within ±2 °C', 'with a 2-degree tolerance', 'if the miss is 2 °C or less', 'counting errors up to 2.0 °C as a hit', 'allowing two degrees either way']
const SOURCE_NOTE = 'Observed values are ERA5-based reanalysis from the Open-Meteo historical archive for the local calendar day; a single rain gauge or thermometer nearby can differ.'

const CONTEXTS = [
  '', '', '', 'I manage a rice drying yard. ', 'This is for a crop-insurance claim. ', 'We planned an outdoor event around this forecast. ',
  'I am auditing a weather provider. ', 'A farmer asked me to check this. ', 'We delayed harvest because of it. ',
  'For a construction site log: ', 'Our school cancelled sports day over it. ', 'I run a small fishing business. ',
  'Logistics team question. ', 'For a research notebook: ', 'My street market stall depends on this. ',
  'Quick one from a delivery dispatcher. ', 'Need this for a wedding venue dispute. ', 'I grow vegetables for the local market. ',
  'Our airline ops desk wants to know. ', 'Settling a bet with a friend: ', 'I coach a youth football team. ',
  'Writing a blog post on forecast skill. ', 'For our cooperative meeting minutes: ', 'Our solar farm crew asked. ',
  'Background for a news story: ', 'My tea plantation logs this daily. ', 'Checking for a road-works contractor. ',
]

// ---------- question writers ----------
function rainRow(r, loc, date, fc, ob) {
  const ctx = pick(r, CONTEXTS), d = dateText(r, date), BAND_RULE = pick(r, BAND_RULES), fb = band(fc), obb = band(ob), ok = fb === obb
  const diff = round(Math.abs(ob - fc), 1), dir = ob > fc ? 'under-forecast' : ob < fc ? 'over-forecast' : 'matched'
  const prompt = pick(r, [
    () => `${ctx}A forecast issued the day before called for ${fmt(fc)} mm of rain in ${loc} on ${d}. How much actually fell that day, and did the forecast verify? Count it as verified when both amounts are in the same band: ${BAND_RULE}.`,
    () => `Did the rain forecast for ${loc} on ${d} hold up? The day-ahead forecast said ${fmt(fc)} mm. ${ctx}Give the observed daily total and say whether it verified, using these bands: ${BAND_RULE}.`,
    () => `${ctx}Check this forecast — "${loc}, ${d}: ${fmt(fc)} mm of rain expected", issued one day ahead. What was the observed precipitation for that local day, and was the forecast in the right intensity band (${BAND_RULE})?`,
    () => `Forecast verification. Location: ${loc}. Date: ${d}. Day-ahead forecast: ${fmt(fc)} mm precipitation. ${ctx}Report the recorded total and whether the forecast verified by band (${BAND_RULE}).`,
    () => `${ctx}Forecasters expected ${fmt(fc)} mm of rain for ${loc} on ${d} (forecast made the previous day). What did the day actually bring, and was the call right? Judge by band: ${BAND_RULE}.`,
    () => `In ${loc}, the previous day's forecast for ${d} was ${fmt(fc)} mm of precipitation. ${ctx}Was that forecast verified by what was observed? Use bands ${BAND_RULE}, and state the observed amount.`,
    () => `${fmt(fc)} mm — that was the rain total predicted a day in advance for ${loc}, ${d}. ${ctx}Score it against the observed total using ${BAND_RULE}.`,
    () => `${ctx}How accurate was the next-day rainfall outlook (${fmt(fc)} mm) for ${loc} on ${d}? I need the measured amount plus a verified / not verified verdict based on ${BAND_RULE}.`,
    () => `Was ${loc} as wet as predicted on ${d}? ${ctx}The 24-hour-ahead forecast showed ${fmt(fc)} mm. Compare with observations; verification rule: ${BAND_RULE}.`,
    () => `${ctx}Post-event review: ${loc} expected ${fmt(fc)} mm of precipitation on ${d}, per a forecast from the day before. Did reality match? Classify both values (${BAND_RULE}) and give the observed number.`,
  ])()
  const truth = `Observed: ${fmt(ob)} mm of precipitation in ${loc} on ${human(date)} (${date}, local day). The forecast was ${fmt(fc)} mm, so it ${dir === 'matched' ? 'matched exactly' : `${dir} by ${fmt(diff)} mm`}. Bands: forecast ${fb}, observed ${obb}, so the forecast ${ok ? 'VERIFIED' : 'did NOT verify'}. ${SOURCE_NOTE}`
  const chosen = ok
    ? `Yes, it verified. About ${fmt(ob)} mm was recorded in ${loc} on ${human(date)} against a forecast of ${fmt(fc)} mm, and both fall in the ${obb} band${diff > 0 ? `, even though the forecast was off by ${fmt(diff)} mm` : ''}.`
    : `No, the forecast did not verify. Roughly ${fmt(ob)} mm was recorded in ${loc} on ${human(date)} (${obb}), while ${fmt(fc)} mm (${fb}) had been forecast — a ${dir === 'under-forecast' ? 'shortfall' : 'overestimate'} of ${fmt(diff)} mm.`
  const fakeOb = pick(r, ['dry', 'light', 'moderate', 'heavy'].filter(b => b !== obb).map(b => ({ dry: 0.2, light: 4.6, moderate: 18.3, heavy: 41.7 })[b]))
  const rejected = pick(r, [
    () => ok ? `It did not verify: ${fmt(ob)} mm was observed instead of the ${fmt(fc)} mm forecast, so the forecast was wrong.` : `It verified: ${fmt(fc)} mm forecast and ${fmt(ob)} mm observed are close enough for a daily rain forecast.`,
    () => `Records show ${fmt(fakeOb)} mm fell in ${loc} that day, so the forecast ${band(fakeOb) === fb ? 'verified' : 'did not verify'}.`,
    () => `Rain in ${loc} at that time of year is hard to pin down, so the forecast was probably roughly right. Exact daily totals are not usually published.`,
    ...(ok ? [] : [() => `${fmt(fc)} mm of rain was recorded, exactly as forecast, so the forecast verified.`]),
  ])()
  return { prompt, truth, chosen, rejected, verified: ok }
}

function tempRow(r, loc, date, fc, ob, kind) {
  const ctx = pick(r, CONTEXTS), d = dateText(r, date), tol = pick(r, TOLS), err = round(fc - ob, 1), ok = Math.abs(err) <= 2.0
  const name = kind === 'tmax' ? 'maximum (daytime high) temperature' : 'minimum (overnight low) temperature'
  const short = kind === 'tmax' ? 'high' : 'low'
  const prompt = pick(r, [
    () => `${ctx}The day-ahead forecast for ${loc} on ${d} gave a ${short} of ${fmt(fc)} °C. What was the actual ${name} that day, and did the forecast verify ${tol}?`,
    () => `Did the temperature forecast verify? ${loc}, ${d}: a ${short} of ${fmt(fc)} °C was forecast the previous day. ${ctx}State the observed daily ${short} and whether it verified ${tol}.`,
    () => `${ctx}Forecast check for ${loc}. On ${d} the forecast made one day earlier said the ${short} would be ${fmt(fc)} °C. How does that compare with what was observed? Treat an error of 2 °C or less as verified.`,
    () => `Verification request — ${loc}, ${d}, forecast daily ${short} ${fmt(fc)} °C (issued a day ahead). ${ctx}What was the observed ${short}, and is the forecast verified using a ±2.0 °C tolerance?`,
    () => `${ctx}Yesterday's forecast for ${d} in ${loc} put the ${short} at ${fmt(fc)} °C. Was it right? Give the observed ${name} and say whether it verified (${tol}).`,
    () => `${fmt(fc)} °C was the predicted ${short} for ${loc} on ${d}, issued 24 hours ahead. ${ctx}What did thermometers actually show, and does it count as verified ${tol}?`,
    () => `${ctx}Score a next-day temperature call: ${loc}, ${d}, forecast ${short} ${fmt(fc)} °C. Report the observed value and a verdict, ${tol}.`,
    () => `How close was the day-before forecast ${short} (${fmt(fc)} °C) for ${loc} on ${d}? ${ctx}Compare with the observed daily ${short}; verified ${tol}.`,
  ])()
  const truth = `Observed: a daily ${short} of ${fmt(ob)} °C in ${loc} on ${human(date)} (${date}, local day). The forecast was ${fmt(fc)} °C, an error of ${err > 0 ? '+' : ''}${fmt(err)} °C (forecast minus observed), so with a ±2 °C tolerance it ${ok ? 'VERIFIED' : 'did NOT verify'}. ${SOURCE_NOTE}`
  const chosen = ok
    ? `It verified. The observed ${short} in ${loc} on ${human(date)} was about ${fmt(ob)} °C versus ${fmt(fc)} °C forecast, an error of ${fmt(Math.abs(err))} °C, within the 2 °C tolerance.`
    : `It did not verify. The observed ${short} was about ${fmt(ob)} °C, but ${fmt(fc)} °C was forecast, so the forecast was ${fmt(Math.abs(err))} °C too ${err > 0 ? 'warm' : 'cold'} — outside ±2 °C.`
  const fake = round(ob + (r() < 0.5 ? -1 : 1) * (4 + Math.floor(r() * 5)), 1)
  const rejected = pick(r, [
    () => ok ? `It did not verify: the observed ${short} was ${fmt(ob)} °C, not ${fmt(fc)} °C, so the forecast missed.` : `It verified: ${fmt(fc)} °C forecast against ${fmt(ob)} °C observed is a normal margin for a day-ahead forecast.`,
    () => `The observed ${short} was ${fmt(fake)} °C, so the forecast ${Math.abs(fc - fake) <= 2 ? 'verified' : 'did not verify'}.`,
    () => `Temperatures in ${loc} around that date are usually close to the seasonal average, so the forecast was most likely accurate.`,
  ])()
  return { prompt, truth, chosen, rejected, verified: ok }
}

// ---------- similarity guard (character trigram Dice) ----------
function grams(s) { s = s.toLowerCase().replace(/\s+/g, ' '); const g = new Map(); for (let i = 0; i < s.length - 2; i++) { const k = s.slice(i, i + 3); g.set(k, (g.get(k) || 0) + 1) } return g }
function dice(a, b) { let inter = 0, na = 0, nb = 0; for (const v of a.values()) na += v; for (const v of b.values()) nb += v; for (const [k, v] of a) inter += Math.min(v, b.get(k) || 0); return 2 * inter / (na + nb) }

// ---------- validation (mirrors the documented server checks) ----------
function validate(row) {
  const bad = []
  if (row.prompt.length < 16 || row.prompt.length > 400) bad.push('prompt length (judge reads 400 chars)')
  for (const f of ['truth', 'chosen', 'rejected']) if (row[f].length < 8 || row[f].length > 32000) bad.push(f + ' length')
  if (row.truth.length > 700) bad.push('truth over 700 chars (judge reads 700)')
  if (row.chosen === row.rejected || row.truth === row.rejected) bad.push('identical answers')
  if (!/\d/.test(row.chosen)) bad.push('chosen has no number')
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(JSON.stringify(row))) bad.push('control characters')
  if (Buffer.byteLength(JSON.stringify(row)) > 65536) bad.push('row over 64 KiB')
  return bad
}

// ---------- main ----------
const candidates = []
for (const [loc, lat, lon] of cities) {
  process.stdout.write(`${loc} … `)
  const slug = loc.replace(/[^a-z0-9]+/gi, '_')
  const f = MOCK ? mockHourly(loc + 'f', true) : await getRange(forecastUrl, lat, lon, slug + '.forecast')
  const o = MOCK ? mockHourly(loc + 'f', false) : await getRange(observedUrl, lat, lon, slug + '.observed')
  const F = daily(f.hourly.time, f.hourly.precipitation_previous_day1, f.hourly.temperature_2m_previous_day1)
  const O = daily(o.hourly.time, o.hourly.precipitation, o.hourly.temperature_2m)
  const dates = [...F.keys()].filter(d => O.has(d))
  console.log(`${dates.length} complete days`)
  const r = rng(loc)
  const shuffled = dates.map(d => [r(), d]).sort((a, b) => a[0] - b[0]).map(x => x[1])
  const used = new Set()
  const take = (n, test, make) => { let k = 0; for (const d of shuffled) { if (k >= n) break; if (used.has(d) || !test(F.get(d), O.get(d))) continue; used.add(d); candidates.push({ loc, lat, lon, date: d, ...make(d, F.get(d), O.get(d)) }); k++ } }
  // A balanced mix: wet days that verified, wet days that missed, a false alarm, a dry day, temperatures.
  take(3, (a, b) => (a.rain >= 1 || b.rain >= 1) && band(a.rain) === band(b.rain), (d, a, b) => ({ kind: 'rain', ...rainRow(r, loc, d, a.rain, b.rain) }))
  take(3, (a, b) => (a.rain >= 1 || b.rain >= 1) && band(a.rain) !== band(b.rain), (d, a, b) => ({ kind: 'rain', ...rainRow(r, loc, d, a.rain, b.rain) }))
  take(1, (a, b) => a.rain < 1 && b.rain < 1, (d, a, b) => ({ kind: 'rain', ...rainRow(r, loc, d, a.rain, b.rain) }))
  take(2, (a, b) => Math.abs(a.tmax - b.tmax) <= 2, (d, a, b) => ({ kind: 'tmax', ...tempRow(r, loc, d, a.tmax, b.tmax, 'tmax') }))
  take(1, (a, b) => Math.abs(a.tmax - b.tmax) > 2, (d, a, b) => ({ kind: 'tmax', ...tempRow(r, loc, d, a.tmax, b.tmax, 'tmax') }))
  take(2, () => true, (d, a, b) => ({ kind: 'tmin', ...tempRow(r, loc, d, a.tmin, b.tmin, 'tmin') }))
}

const kept = [], keptGrams = [], dropped = { similar: 0, invalid: 0 }
for (const c of candidates) {
  const problems = validate(c)
  if (problems.length) { dropped.invalid++; console.warn('invalid:', c.loc, c.date, problems.join(', ')); continue }
  const g = grams(c.prompt)
  if (keptGrams.some(k => dice(g, k) >= SIMILARITY_LIMIT)) { dropped.similar++; continue }
  kept.push(c); keptGrams.push(g)
}

const rows = kept.map(c => ({
  intent_id: INTENT, label_kind: 'preference_pair',
  prompt: c.prompt, truth: c.truth, chosen: c.chosen, rejected: c.rejected,
  provenance: { source_kind: 'public_api', source_url: observedUrl(c.lat, c.lon, c.date, c.date) },
}))
const file = path.join(OUT, MOCK ? 'mock-rows.jsonl' : 'rows.jsonl')
fs.writeFileSync(file, rows.map(r => JSON.stringify(r)).join('\n') + '\n')

// Human-readable sheet for spot checks.
const review = kept.map((c, i) => `#${i + 1} ${c.kind} ${c.loc} ${c.date} ${c.verified ? 'VERIFIED' : 'NOT verified'}\nQ: ${c.prompt}\nTRUTH: ${c.truth}\nGOOD: ${c.chosen}\nBAD: ${c.rejected}\n`).join('\n')
fs.writeFileSync(path.join(OUT, MOCK ? 'mock-review.txt' : 'review.txt'), review)

const count = k => kept.filter(c => c.kind === k).length
console.log(`\n${rows.length} rows written to ${path.relative(process.cwd(), file)}`)
console.log(`  rain ${count('rain')} · daily high ${count('tmax')} · daily low ${count('tmin')} · verified ${kept.filter(c => c.verified).length} · not verified ${kept.filter(c => !c.verified).length}`)
console.log(`  dropped: ${dropped.similar} too similar, ${dropped.invalid} invalid`)
if (MOCK) console.log('  MOCK DATA — for testing only, never upload this file.')
