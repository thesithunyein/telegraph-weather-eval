// Batch 2: WEATHER_FORECAST_VERIFY_GENERAL preference pairs with edge cases.
// Adds unit conversions (inches, °F, m/s), ambiguous place names, local-day vs UTC-day,
// snow as liquid-water equivalent, desert/polar/equatorial/monsoon climates, wind,
// and forecasts issued two days ahead. Skips prompts too close to batch 1 (out/rows.jsonl).
//
//   node build2.mjs           real data (needs internet), writes out/batch2-rows.jsonl
//   node build2.mjs --mock    offline test with fake data (never upload)
import fs from 'node:fs'
import path from 'node:path'
import { allCities, twins } from './cities2.mjs'

const INTENT = 'WEATHER_FORECAST_VERIFY_GENERAL'
const START = '2024-11-01'
const END = '2025-10-31'
const MOCK = process.argv.includes('--mock')
const DIR = process.cwd()
const CACHE = path.join(DIR, 'cache2')
const OUT = path.join(DIR, 'out')
const SIMILARITY_LIMIT = 0.78
fs.mkdirSync(CACHE, { recursive: true })
fs.mkdirSync(OUT, { recursive: true })

// ---------- data ----------
const forecastUrl = (lat, lon, start = START, end = END) => 'https://previous-runs-api.open-meteo.com/v1/forecast?' + new URLSearchParams({
  latitude: lat, longitude: lon, start_date: start, end_date: end, timezone: 'auto',
  hourly: 'precipitation_previous_day1,temperature_2m_previous_day1,wind_speed_10m_previous_day1,precipitation_previous_day2,temperature_2m_previous_day2',
})
const observedUrl = (lat, lon, start = START, end = END) => 'https://archive-api.open-meteo.com/v1/archive?' + new URLSearchParams({
  latitude: lat, longitude: lon, start_date: start, end_date: end, timezone: 'auto',
  hourly: 'precipitation,temperature_2m,wind_speed_10m,snowfall',
})
const sourceUrl = (lat, lon, date) => observedUrl(lat, lon, date, date)

async function getJson(url, file) {
  const cached = path.join(CACHE, file)
  if (fs.existsSync(cached)) return JSON.parse(fs.readFileSync(cached, 'utf8'))
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) })
      if (res.ok) { const json = await res.json(); fs.writeFileSync(cached, JSON.stringify(json)); return json }
      console.warn(`\n  HTTP ${res.status} for ${file}, retry ${attempt}/6`)
    } catch (error) {
      console.warn(`\n  connection problem for ${file} (${error.cause?.code || error.name}), retry ${attempt}/6`)
    }
    await new Promise(r => setTimeout(r, 4000 * attempt))
  }
  throw new Error('Could not download ' + url + '\nCheck your internet, then run node build2.mjs again (finished parts are saved).')
}
async function getRange(makeUrl, lat, lon, file) {
  const merged = { hourly: {} }
  for (let s = new Date(START + 'T00:00Z'); s <= new Date(END + 'T00:00Z');) {
    const e = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 3, 0))
    const from = s.toISOString().slice(0, 10), to = (e > new Date(END + 'T00:00Z') ? new Date(END + 'T00:00Z') : e).toISOString().slice(0, 10)
    const part = await getJson(makeUrl(lat, lon, from, to), `${file}.${from}.json`)
    if (merged.utc_offset_seconds === undefined) merged.utc_offset_seconds = part.utc_offset_seconds
    for (const [k, v] of Object.entries(part.hourly || {})) merged.hourly[k] = (merged.hourly[k] || []).concat(v)
    s = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 3, 1))
    await new Promise(r => setTimeout(r, 300))
  }
  return merged
}

function rng(seed) {
  let a = typeof seed === 'number' ? seed : [...String(seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0, 7)
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
}
function mockData(seed, forecast, tags) {
  const r = rng(seed), time = [], o = {}
  const keys = forecast
    ? ['precipitation_previous_day1', 'temperature_2m_previous_day1', 'wind_speed_10m_previous_day1', 'precipitation_previous_day2', 'temperature_2m_previous_day2']
    : ['precipitation', 'temperature_2m', 'wind_speed_10m', 'snowfall']
  keys.forEach(k => { o[k] = [] })
  const base = tags.includes('polar') ? -12 : tags.includes('desert') ? 30 : 22
  for (let d = new Date(START + 'T00:00Z'); d <= new Date(END + 'T23:00Z'); d = new Date(d.getTime() + 3600e3)) {
    time.push(d.toISOString().slice(0, 16))
    const day = Math.floor(d.getTime() / 86400e3), wet = rng(String(seed) + day)() < (tags.includes('desert') ? 0.05 : 0.4)
    const p = wet ? +(r() * 5).toFixed(1) : 0, t = +(base + 6 * Math.sin((d.getUTCHours() - 9) / 24 * 2 * Math.PI) + r() * 2).toFixed(1), w = +(5 + r() * 25).toFixed(1)
    if (forecast) { o[keys[0]].push(+(p * (0.4 + r() * 1.2)).toFixed(1)); o[keys[1]].push(+(t + r() * 4 - 2).toFixed(1)); o[keys[2]].push(+(w + r() * 16 - 8).toFixed(1)); o[keys[3]].push(+(p * (0.3 + r() * 1.5)).toFixed(1)); o[keys[4]].push(+(t + r() * 6 - 3).toFixed(1)) }
    else { o.precipitation.push(p); o.temperature_2m.push(t); o.wind_speed_10m.push(w); o.snowfall.push(t < 0 ? +(p * 0.7).toFixed(2) : 0) }
  }
  return { utc_offset_seconds: tags.includes('tz') ? 46800 : 0, hourly: { time, ...o } }
}

const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d
function dailyLocal(h, keys) {
  const days = new Map()
  h.time.forEach((t, i) => { const k = t.slice(0, 10); if (!days.has(k)) days.set(k, []); days.get(k).push(i) })
  const out = new Map()
  for (const [date, idx] of days) {
    if (idx.length !== 24 || keys.some(k => idx.some(i => h[k]?.[i] == null))) continue
    const col = k => idx.map(i => h[k][i])
    out.set(date, Object.fromEntries(keys.map(k => [k, col(k)])))
  }
  return out
}
// Precipitation per UTC calendar day, from local hourly times and the fixed UTC offset.
function dailyUtcRain(h, offset) {
  const days = new Map()
  h.time.forEach((t, i) => {
    const utc = new Date(Date.parse(t + ':00Z') - offset * 1000).toISOString().slice(0, 10)
    if (!days.has(utc)) days.set(utc, []); days.get(utc).push(h.precipitation[i])
  })
  const out = new Map()
  for (const [d, v] of days) if (v.length === 24 && v.every(x => x != null)) out.set(d, round(v.reduce((a, b) => a + b, 0), 1))
  return out
}
const sum = a => round(a.reduce((x, y) => x + y, 0), 1), max = a => round(Math.max(...a), 1), min = a => round(Math.min(...a), 1)

// ---------- text helpers ----------
const fmt = x => x.toFixed(1)
const pick = (r, list) => list[Math.floor(r() * list.length)]
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const human = iso => { const d = new Date(iso + 'T12:00Z'); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` }
function dateText(r, iso) {
  const d = new Date(iso + 'T12:00Z'), day = d.getUTCDate(), m = MONTHS[d.getUTCMonth()], y = d.getUTCFullYear()
  return pick(r, [iso, `${day} ${m} ${y}`, `${m} ${day}, ${y}`, `${WEEKDAYS[d.getUTCDay()]} ${day} ${m} ${y}`, `${m.slice(0, 3)} ${day} ${y}`, `${String(day).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${y} (day/month/year)`])
}
const band = mm => mm < 1 ? 'dry' : mm < 10 ? 'light' : mm < 30 ? 'moderate' : 'heavy'
const BAND_RULES = [
  'dry under 1 mm, light 1 to under 10 mm, moderate 10 to under 30 mm, heavy 30 mm or more',
  'bands split at 1, 10 and 30 mm',
  '<1 mm dry, 1–<10 light, 10–<30 moderate, ≥30 heavy',
  'the same intensity class (cut-offs 1 mm, 10 mm, 30 mm)',
]
const NOTE = 'Observed values: ERA5-based reanalysis, Open-Meteo historical archive, local calendar day; a nearby gauge or thermometer can differ.'
const CTX = ['', '', '', '', 'Farm cooperative question: ', 'For an insurance adjuster: ', 'Checking a supplier claim. ', 'Mill manager here. ', 'For a dispute log: ',
  'Our irrigation schedule depended on it. ', 'Audit request: ', 'A grain buyer asked. ', 'For harvest records: ', 'Field team query: ', 'From a logistics planner: ',
  'Re-checking an old alert. ', 'Training a forecast reviewer: ', 'For a climate class: ', 'Solar site log: ', 'Fishing co-op asks: ']

// ---------- question kinds ----------
// Each returns { prompt, truth, chosen, rejected, verified } or null when the case does not fit.

function rainLead2(r, loc, date, fc, ob) {
  const ctx = pick(r, CTX), d = dateText(r, date), rule = pick(r, BAND_RULES), fb = band(fc), obb = band(ob), ok = fb === obb, diff = round(Math.abs(ob - fc), 1)
  const prompt = pick(r, [
    () => `${ctx}Two days before ${d}, the forecast for ${loc} said ${fmt(fc)} mm of rain. Was that 48-hour-ahead call right? Give the observed total and judge by ${rule}.`,
    () => `Forecast issued 2 days in advance: ${loc}, ${d}, ${fmt(fc)} mm precipitation. ${ctx}What fell, and does it verify (${rule})?`,
    () => `${ctx}How good was the day-after-tomorrow rain outlook of ${fmt(fc)} mm for ${loc} on ${d}? Observed amount and verdict, please — ${rule}.`,
    () => `Lead time 48 hours. ${ctx}Predicted rain for ${loc} on ${d}: ${fmt(fc)} mm. Check it against observations (${rule}).`,
  ])()
  const truth = `Observed: ${fmt(ob)} mm in ${loc} on ${human(date)} (${date}, local day). The forecast made two days earlier was ${fmt(fc)} mm (error ${fmt(diff)} mm). Bands: forecast ${fb}, observed ${obb}, so it ${ok ? 'VERIFIED' : 'did NOT verify'}. ${NOTE}`
  const chosen = ok ? `Yes. About ${fmt(ob)} mm fell against ${fmt(fc)} mm forecast two days ahead; both are ${obb}, so it verified.`
    : `No. About ${fmt(ob)} mm (${obb}) fell, but ${fmt(fc)} mm (${fb}) was forecast two days ahead, a ${fmt(diff)} mm miss.`
  const rejected = pick(r, [
    () => ok ? `It missed: ${fmt(ob)} mm is not ${fmt(fc)} mm, so the forecast failed.` : `Close enough: ${fmt(fc)} mm against ${fmt(ob)} mm is fine for a 2-day forecast, so it verified.`,
    () => `Two-day forecasts cannot be verified against a single day's rain, so there is no verdict.`,
  ])()
  return { prompt, truth, chosen, rejected, verified: ok }
}

function tmaxLead2(r, loc, date, fc, ob) {
  const ctx = pick(r, CTX), d = dateText(r, date), err = round(fc - ob, 1), ok = Math.abs(err) <= 2
  const prompt = pick(r, [
    () => `${ctx}The high for ${loc} on ${d} was forecast at ${fmt(fc)} °C two days in advance. Observed high, and did it verify within 2 °C?`,
    () => `48-hour forecast check — ${loc}, ${d}: predicted maximum ${fmt(fc)} °C. ${ctx}Was it within ±2 °C of what was recorded?`,
    () => `${ctx}Two days ahead, forecasters gave ${loc} a high of ${fmt(fc)} °C for ${d}. What was the real high, and is a miss of 2 °C or less the case here?`,
  ])()
  const truth = `Observed: daily high ${fmt(ob)} °C in ${loc} on ${human(date)} (${date}, local day). Two-day-ahead forecast ${fmt(fc)} °C, error ${err > 0 ? '+' : ''}${fmt(err)} °C, so with ±2 °C it ${ok ? 'VERIFIED' : 'did NOT verify'}. ${NOTE}`
  const chosen = ok ? `It verified: the high was about ${fmt(ob)} °C, ${fmt(Math.abs(err))} °C from the ${fmt(fc)} °C forecast.`
    : `It did not verify: the high was about ${fmt(ob)} °C, ${fmt(Math.abs(err))} °C ${err > 0 ? 'below' : 'above'} the ${fmt(fc)} °C forecast.`
  const rejected = ok ? `It did not verify, because any temperature miss on a two-day forecast counts as a failure.` : `It verified; a ${fmt(Math.abs(err))} °C miss is normal two days out.`
  return { prompt, truth, chosen, rejected, verified: ok }
}

function wind(r, loc, date, fc, ob) {
  const ctx = pick(r, CTX), d = dateText(r, date), err = round(fc - ob, 1), ok = Math.abs(err) <= 10
  const ms = x => round(x / 3.6, 1)
  const prompt = pick(r, [
    () => `${ctx}A day-ahead forecast put the strongest 10 m wind (hourly mean) in ${loc} on ${d} at ${fmt(fc)} km/h. What was observed, and is that within ±10 km/h?`,
    () => `Wind check for ${loc}, ${d}: forecast daily peak hourly wind ${fmt(fc)} km/h, issued one day before. ${ctx}Observed peak and verdict (tolerance 10 km/h)?`,
    () => `${ctx}Did the next-day wind forecast for ${loc} (${fmt(fc)} km/h maximum sustained, 10 m) verify on ${d}? Allow 10 km/h either way.`,
  ])()
  const truth = `Observed: peak hourly-mean 10 m wind ${fmt(ob)} km/h (${fmt(ms(ob))} m/s) in ${loc} on ${human(date)} (${date}, local day). Forecast ${fmt(fc)} km/h, error ${err > 0 ? '+' : ''}${fmt(err)} km/h, so with ±10 km/h it ${ok ? 'VERIFIED' : 'did NOT verify'}. Gusts are not included. ${NOTE}`
  const chosen = ok ? `It verified: the peak sustained wind was about ${fmt(ob)} km/h against ${fmt(fc)} km/h forecast.`
    : `It did not verify: the peak sustained wind was about ${fmt(ob)} km/h, ${fmt(Math.abs(err))} km/h from the ${fmt(fc)} km/h forecast.`
  // Typical unit slip: the m/s value read as km/h.
  const slip = ms(ob), slipOk = Math.abs(fc - slip) <= 10
  const flip = ok ? `It missed: ${fmt(fc)} km/h was forecast but ${fmt(ob)} km/h was observed.` : `It verified: ${fmt(fc)} and ${fmt(ob)} km/h are both breezy days.`
  const rejected = slipOk !== ok && r() < 0.6 ? `The observed peak was ${fmt(slip)} km/h, so the forecast ${slipOk ? 'verified' : 'did not verify'}.` : flip
  return { prompt, truth, chosen, rejected, verified: ok }
}

function rainInches(r, loc, date, fcMm, ob) {
  const ctx = pick(r, CTX), d = dateText(r, date), rule = pick(r, BAND_RULES)
  const fcIn = round(fcMm / 25.4, 2), fc = round(fcIn * 25.4, 1), fb = band(fc), obb = band(ob), ok = fb === obb
  if (fcIn < 0.01 && ob < 1) return null
  const prompt = pick(r, [
    () => `${ctx}A US-style forecast said ${fcIn.toFixed(2)} in of rain for ${loc} on ${d} (issued the day before). Observations are in mm. Did it verify? Bands: ${rule}.`,
    () => `Forecast in inches, check in millimetres: ${loc}, ${d}, ${fcIn.toFixed(2)} inches expected a day ahead. ${ctx}Observed total and verdict by ${rule}?`,
    () => `${ctx}${fcIn.toFixed(2)}" of precipitation was forecast for ${loc} on ${d}. Convert and compare with the recorded total in mm (${rule}).`,
  ])()
  const truth = `Forecast ${fcIn.toFixed(2)} in = ${fmt(fc)} mm (1 in = 25.4 mm). Observed: ${fmt(ob)} mm (${(ob / 25.4).toFixed(2)} in) in ${loc} on ${human(date)} (${date}, local day). Bands: forecast ${fb}, observed ${obb}, so it ${ok ? 'VERIFIED' : 'did NOT verify'}. ${NOTE}`
  const chosen = `${ok ? 'Verified' : 'Not verified'}: ${fcIn.toFixed(2)} in is ${fmt(fc)} mm (${fb}), and about ${fmt(ob)} mm (${obb}) was observed.`
  // Unit slip: the inch figure treated as millimetres.
  const slipOk = band(fcIn) === obb
  const rejected = slipOk === ok
    ? (ok ? `Not verified: ${fcIn.toFixed(2)} in and ${fmt(ob)} mm are different amounts.` : `Verified: ${fcIn.toFixed(2)} in matches ${fmt(ob)} mm closely enough.`)
    : `${fcIn.toFixed(2)} mm was forecast and ${fmt(ob)} mm observed, so the forecast ${slipOk ? 'verified' : 'did not verify'}.`
  return { prompt, truth, chosen, rejected, verified: ok }
}

function tmaxFahrenheit(r, loc, date, fcC, ob) {
  const ctx = pick(r, CTX), d = dateText(r, date)
  const fcF = round(fcC * 9 / 5 + 32, 1), fc = round((fcF - 32) * 5 / 9, 1), err = round(fc - ob, 1), ok = Math.abs(err) <= 2
  const prompt = pick(r, [
    () => `${ctx}The day-ahead forecast high for ${loc} on ${d} was ${fmt(fcF)} °F. Records are in °C. Did it verify within 2 °C (3.6 °F)?`,
    () => `Fahrenheit forecast, Celsius records: ${loc}, ${d}, predicted high ${fmt(fcF)} °F one day before. ${ctx}Observed high and verdict (±2 °C)?`,
    () => `${ctx}Convert and check: ${fmt(fcF)} °F was the forecast maximum for ${loc} on ${d}. Was the recorded high within ±2 °C?`,
  ])()
  const truth = `Forecast ${fmt(fcF)} °F = ${fmt(fc)} °C (°C = (°F − 32) × 5/9). Observed high: ${fmt(ob)} °C (${fmt(ob * 9 / 5 + 32)} °F) in ${loc} on ${human(date)} (${date}, local day). Error ${err > 0 ? '+' : ''}${fmt(err)} °C, so it ${ok ? 'VERIFIED' : 'did NOT verify'}. ${NOTE}`
  const chosen = `${ok ? 'Verified' : 'Not verified'}: ${fmt(fcF)} °F is ${fmt(fc)} °C, and the observed high was about ${fmt(ob)} °C (${fmt(Math.abs(err))} °C apart).`
  const rejected = pick(r, [
    () => `Not verified: the forecast said ${fmt(fcF)} but the high was only ${fmt(ob)}, a ${fmt(Math.abs(fcF - ob))}-degree miss.`,
    () => `Converting with °C = °F − 32 gives ${fmt(fcF - 32)} °C against ${fmt(ob)} °C, so it ${Math.abs(fcF - 32 - ob) <= 2 ? 'verified' : 'did not verify'}.`,
  ])()
  if (/Converting/.test(rejected) && (Math.abs(fcF - 32 - ob) <= 2) === ok) return { prompt, truth, chosen, rejected: `Not verified: the forecast said ${fmt(fcF)} but the high was only ${fmt(ob)}, a ${fmt(Math.abs(fcF - ob))}-degree miss.`, verified: ok }
  return { prompt, truth, chosen, rejected, verified: ok }
}

function snowWater(r, loc, date, fc, ob, snowCm) {
  const ctx = pick(r, CTX), d = dateText(r, date), rule = pick(r, BAND_RULES), fb = band(fc), obb = band(ob), ok = fb === obb
  const prompt = pick(r, [
    () => `${ctx}It snowed in ${loc} on ${d}. The day-ahead forecast gave ${fmt(fc)} mm of precipitation as liquid-water equivalent. What was observed (water equivalent, not snow depth), and did it verify? ${rule}.`,
    () => `Snow day check — ${loc}, ${d}: forecast precipitation ${fmt(fc)} mm water equivalent, issued a day ahead. ${ctx}Observed melted total and verdict (${rule})?`,
  ])()
  const truth = `Observed: ${fmt(ob)} mm liquid-water equivalent in ${loc} on ${human(date)} (${date}, local day), including about ${fmt(snowCm)} cm of fresh snowfall. Forecast ${fmt(fc)} mm. Bands: forecast ${fb}, observed ${obb}, so it ${ok ? 'VERIFIED' : 'did NOT verify'}. Snow depth in cm is not the same as precipitation in mm. ${NOTE}`
  const chosen = `${ok ? 'Verified' : 'Not verified'}: about ${fmt(ob)} mm water equivalent fell (${obb}) against ${fmt(fc)} mm forecast (${fb}); the ${fmt(snowCm)} cm of snow is depth, not precipitation.`
  const depthMm = round(snowCm * 10, 1)
  const rejected = band(depthMm) !== obb
    ? `About ${fmt(snowCm)} cm of snow fell, which is ${fmt(depthMm)} mm, so the forecast ${band(depthMm) === fb ? 'verified' : 'did not verify'}.`
    : (ok ? `It did not verify: snow cannot be compared with a rain forecast.` : `It verified: snow days always match a precipitation forecast.`)
  return { prompt, truth, chosen, rejected, verified: ok }
}

const short = name => name.replace(/, United States$/, '').replace(/ \((the country|US state)\)/, '')
function twinCase(r, loc, other, date, fc, ob, obOther, kind) {
  const ctx = pick(r, CTX), d = dateText(r, date)
  if (kind === 'rain') {
    const rule = pick(r, BAND_RULES), fb = band(fc), obb = band(ob), ok = fb === obb
    const prompt = pick(r, [
      () => `${ctx}Place: ${loc} (not ${other}). The day-ahead forecast for ${d} was ${fmt(fc)} mm of rain. What fell there, and did it verify? ${rule}.`,
      () => `Careful with the name: ${loc}. ${ctx}A forecast issued the day before gave ${fmt(fc)} mm for ${d}. Observed total and verdict (${rule})?`,
    ])()
    const truth = `Observed in ${loc}: ${fmt(ob)} mm on ${human(date)} (${date}, local day). Forecast ${fmt(fc)} mm. Bands: forecast ${fb}, observed ${obb}, so it ${ok ? 'VERIFIED' : 'did NOT verify'}. Not to be confused with ${other}, which recorded ${fmt(obOther)} mm that day. ${NOTE}`
    const chosen = `${ok ? 'Verified' : 'Not verified'}: ${loc} recorded about ${fmt(ob)} mm (${obb}) against ${fmt(fc)} mm forecast (${fb}).`
    const rejected = `${short(other)} recorded ${fmt(obOther)} mm that day, so the forecast ${band(obOther) === fb ? 'verified' : 'did not verify'}.`
    return { prompt, truth, chosen, rejected, verified: ok }
  }
  const err = round(fc - ob, 1), ok = Math.abs(err) <= 2
  const prompt = pick(r, [
    () => `${ctx}${loc} — not ${other}. The forecast high for ${d}, issued a day ahead, was ${fmt(fc)} °C. Did it verify within ±2 °C?`,
    () => `Ambiguous name, so to be exact: ${loc}. ${ctx}Day-ahead forecast high for ${d}: ${fmt(fc)} °C. Observed high and verdict (±2 °C)?`,
  ])()
  const truth = `Observed high in ${loc}: ${fmt(ob)} °C on ${human(date)} (${date}, local day). Forecast ${fmt(fc)} °C, error ${err > 0 ? '+' : ''}${fmt(err)} °C, so it ${ok ? 'VERIFIED' : 'did NOT verify'}. ${other} had a high of ${fmt(obOther)} °C that day and is a different place. ${NOTE}`
  const chosen = `${ok ? 'Verified' : 'Not verified'}: ${loc} reached about ${fmt(ob)} °C against the ${fmt(fc)} °C forecast.`
  const rejected = `${short(other)} reached ${fmt(obOther)} °C that day, so the forecast ${Math.abs(fc - obOther) <= 2 ? 'verified' : 'did not verify'}.`
  return { prompt, truth, chosen, rejected, verified: ok }
}

function tzCase(r, loc, date, fc, ob, obUtc, offset) {
  const ctx = pick(r, CTX), d = dateText(r, date), rule = pick(r, BAND_RULES), fb = band(fc), obb = band(ob), ok = fb === obb
  const h = offset / 3600, off = `UTC${h >= 0 ? '+' : '−'}${Math.floor(Math.abs(h))}${Math.abs(h) % 1 ? ':' + String(Math.round(Math.abs(h) % 1 * 60)).padStart(2, '0') : ''}`
  const prompt = pick(r, [
    () => `${ctx}${loc} is on ${off}. The day-ahead forecast for its local day ${d} was ${fmt(fc)} mm of rain. Using the local calendar day (not UTC), what fell and did it verify? ${rule}.`,
    () => `Local-day check, ${loc} (${off}): ${fmt(fc)} mm forecast for ${d}. ${ctx}Observed local-day total and verdict (${rule})? Do not use the UTC day.`,
  ])()
  const truth = `Observed: ${fmt(ob)} mm in ${loc} over the local day ${human(date)} (${date}, ${off}). Forecast ${fmt(fc)} mm. Bands: forecast ${fb}, observed ${obb}, so it ${ok ? 'VERIFIED' : 'did NOT verify'}. The UTC day ${date} would give ${fmt(obUtc)} mm, which is the wrong window. ${NOTE}`
  const chosen = `${ok ? 'Verified' : 'Not verified'}: the local day in ${loc} had about ${fmt(ob)} mm (${obb}) against ${fmt(fc)} mm forecast (${fb}).`
  const rejected = `The ${date} total (UTC) was ${fmt(obUtc)} mm, so the forecast ${band(obUtc) === fb ? 'verified' : 'did not verify'}.`
  return { prompt, truth, chosen, rejected, verified: ok }
}

function rainLead1(r, loc, date, fc, ob, tags) {
  const ctx = pick(r, CTX), d = dateText(r, date), rule = pick(r, BAND_RULES), fb = band(fc), obb = band(ob), ok = fb === obb, diff = round(Math.abs(ob - fc), 1)
  const climate = tags.includes('desert') ? 'a desert city' : tags.includes('monsoon') ? 'a monsoon city' : tags.includes('polar') ? 'a high-latitude town' : tags.includes('equatorial') ? 'an equatorial city' : tags.includes('highland') ? 'a highland city' : 'this city'
  const prompt = pick(r, [
    () => `${ctx}For ${loc}, ${climate}, the day-ahead forecast on ${d} was ${fmt(fc)} mm of rain. What was observed and did it verify (${rule})?`,
    () => `${loc}, ${d}: ${fmt(fc)} mm forecast one day ahead. ${ctx}Give the measured rain and whether the forecast verified by ${rule}.`,
    () => `${ctx}Rain verification, ${climate} — ${loc} on ${d}. Forecast: ${fmt(fc)} mm. Observed amount and verdict (${rule})?`,
  ])()
  const truth = `Observed: ${fmt(ob)} mm in ${loc} on ${human(date)} (${date}, local day). Day-ahead forecast ${fmt(fc)} mm (error ${fmt(diff)} mm). Bands: forecast ${fb}, observed ${obb}, so it ${ok ? 'VERIFIED' : 'did NOT verify'}. ${NOTE}`
  const chosen = ok ? `Verified: about ${fmt(ob)} mm fell against ${fmt(fc)} mm forecast, both ${obb}.` : `Not verified: about ${fmt(ob)} mm (${obb}) fell, but ${fmt(fc)} mm (${fb}) was forecast.`
  const fake = { dry: 14.2, light: 37.5, moderate: 0.3, heavy: 6.8 }[obb]
  const rejected = pick(r, [
    () => tags.includes('desert') ? `${loc.split(',')[0]} is a desert, so it was dry and the forecast ${fb === 'dry' ? 'verified' : 'did not verify'}.` : `Records show ${fmt(fake)} mm, so the forecast ${band(fake) === fb ? 'verified' : 'did not verify'}.`,
    () => ok ? `Not verified: ${fmt(diff)} mm off.` : `Verified: within normal error for one day ahead.`,
  ])()
  if (tags.includes('desert') && /desert/.test(rejected) && obb === 'dry' && (fb === 'dry') === ok) return { prompt, truth, chosen, rejected: `Records show ${fmt(fake)} mm, so the forecast ${band(fake) === fb ? 'verified' : 'did not verify'}.`, verified: ok }
  return { prompt, truth, chosen, rejected, verified: ok }
}

// ---------- similarity and validation ----------
function grams(s) { s = s.toLowerCase().replace(/\s+/g, ' '); const g = new Map(); for (let i = 0; i < s.length - 2; i++) { const k = s.slice(i, i + 3); g.set(k, (g.get(k) || 0) + 1) } return g }
function dice(a, b) { let inter = 0, na = 0, nb = 0; for (const v of a.values()) na += v; for (const v of b.values()) nb += v; for (const [k, v] of a) inter += Math.min(v, b.get(k) || 0); return 2 * inter / (na + nb) }
function validate(row) {
  const bad = []
  if (row.prompt.length < 16 || row.prompt.length > 400) bad.push('prompt length')
  if (row.truth.length > 700) bad.push('truth over 700')
  for (const f of ['truth', 'chosen', 'rejected']) if (row[f].length < 8) bad.push(f + ' short')
  if (row.chosen === row.rejected || row.truth === row.rejected) bad.push('identical answers')
  if (!/\d/.test(row.chosen)) bad.push('chosen has no number')
  return bad
}

// ---------- main ----------
const series = new Map()
let n = 0
for (const [loc, lat, lon, tags] of allCities) {
  process.stdout.write(`[${++n}/${allCities.length}] ${loc} … `)
  const slug = loc.replace(/[^a-z0-9]+/gi, '_')
  const f = MOCK ? mockData(loc + 'f', true, tags) : await getRange(forecastUrl, lat, lon, slug + '.f')
  const o = MOCK ? mockData(loc + 'f', false, tags) : await getRange(observedUrl, lat, lon, slug + '.o')
  const F = dailyLocal(f.hourly, ['precipitation_previous_day1', 'temperature_2m_previous_day1', 'wind_speed_10m_previous_day1', 'precipitation_previous_day2', 'temperature_2m_previous_day2'])
  const O = dailyLocal(o.hourly, ['precipitation', 'temperature_2m', 'wind_speed_10m', 'snowfall'])
  const U = tags.includes('tz') ? dailyUtcRain(o.hourly, o.utc_offset_seconds ?? 0) : new Map()
  const days = new Map()
  for (const [d, fv] of F) {
    const ov = O.get(d); if (!ov) continue
    days.set(d, {
      f: { rain1: sum(fv.precipitation_previous_day1), tmax1: max(fv.temperature_2m_previous_day1), wind1: max(fv.wind_speed_10m_previous_day1), rain2: sum(fv.precipitation_previous_day2), tmax2: max(fv.temperature_2m_previous_day2) },
      o: { rain: sum(ov.precipitation), tmax: max(ov.temperature_2m), tmin: min(ov.temperature_2m), wind: max(ov.wind_speed_10m), snow: sum(ov.snowfall), rainUtc: U.get(d) },
    })
  }
  series.set(loc, { lat, lon, tags, days, offset: o.utc_offset_seconds ?? 0 })
  console.log(`${days.size} complete days`)
}

const candidates = []
for (const [loc, { lat, lon, tags, days, offset }] of series) {
  const r = rng(loc + '#2')
  const order = [...days.keys()].map(d => [r(), d]).sort((a, b) => a[0] - b[0]).map(x => x[1])
  const used = new Set()
  const take = (count, test, make) => {
    let k = 0
    for (const d of order) {
      if (k >= count) break
      if (used.has(d)) continue
      const v = days.get(d); if (!test(v, d)) continue
      const row = make(v, d); if (!row) continue
      used.add(d); candidates.push({ loc, lat, lon, date: d, ...row }); k++
    }
  }
  const wet = v => v.f.rain2 >= 1 || v.o.rain >= 1
  if (tags.includes('twin')) {
    const pair = twins.find(p => p.some(([n]) => n === loc)), other = pair.find(([n]) => n !== loc)[0], od = series.get(other).days
    take(1, (v, d) => od.has(d) && (band(od.get(d).o.rain) === band(v.f.rain1)) !== (band(v.o.rain) === band(v.f.rain1)), (v, d) => ({ kind: 'twin-rain', ...twinCase(r, loc, other, d, v.f.rain1, v.o.rain, od.get(d).o.rain, 'rain') }))
    take(1, (v, d) => od.has(d) && (Math.abs(v.f.tmax1 - od.get(d).o.tmax) <= 2) !== (Math.abs(v.f.tmax1 - v.o.tmax) <= 2), (v, d) => ({ kind: 'twin-tmax', ...twinCase(r, loc, other, d, v.f.tmax1, v.o.tmax, od.get(d).o.tmax, 'tmax') }))
  }
  if (tags.includes('tz')) take(2, v => v.o.rainUtc !== undefined && Math.abs(v.o.rainUtc - v.o.rain) >= 2 && (band(v.o.rainUtc) === band(v.f.rain1)) !== (band(v.o.rain) === band(v.f.rain1)), (v, d) => ({ kind: 'tz', ...tzCase(r, loc, d, v.f.rain1, v.o.rain, v.o.rainUtc, offset) }))
  if (tags.includes('snow')) take(1, v => v.o.snow >= 0.5 && v.o.tmax < 3, (v, d) => ({ kind: 'snow', ...snowWater(r, loc, d, v.f.rain1, v.o.rain, v.o.snow) }))
  take(1, v => wet(v) && band(v.f.rain2) === band(v.o.rain), (v, d) => ({ kind: 'rain-48h', ...rainLead2(r, loc, d, v.f.rain2, v.o.rain) }))
  take(1, v => wet(v) && band(v.f.rain2) !== band(v.o.rain), (v, d) => ({ kind: 'rain-48h', ...rainLead2(r, loc, d, v.f.rain2, v.o.rain) }))
  take(1, () => true, (v, d) => ({ kind: 'tmax-48h', ...tmaxLead2(r, loc, d, v.f.tmax2, v.o.tmax) }))
  take(1, () => true, (v, d) => ({ kind: 'wind', ...wind(r, loc, d, v.f.wind1, v.o.wind) }))
  take(1, v => v.f.rain1 >= 1 || v.o.rain >= 1, (v, d) => ({ kind: 'units-inch', ...rainInches(r, loc, d, v.f.rain1, v.o.rain) }))
  take(1, () => true, (v, d) => ({ kind: 'units-F', ...tmaxFahrenheit(r, loc, d, v.f.tmax1, v.o.tmax) }))
  if (!tags.includes('twin') && (tags.length || r() < 0.5)) {
    take(1, v => v.o.rain >= 1 || v.f.rain1 >= 1, (v, d) => ({ kind: 'climate-rain', ...rainLead1(r, loc, d, v.f.rain1, v.o.rain, tags) }))
    if (tags.includes('desert')) take(1, v => v.o.rain < 1 && v.f.rain1 < 1, (v, d) => ({ kind: 'climate-rain', ...rainLead1(r, loc, d, v.f.rain1, v.o.rain, tags) }))
  }
}

// De-duplicate against batch 1 prompts and within batch 2.
const keptGrams = []
const batch1File = path.join(OUT, MOCK ? 'mock-rows.jsonl' : 'rows.jsonl')
if (fs.existsSync(batch1File)) for (const l of fs.readFileSync(batch1File, 'utf8').split('\n').filter(Boolean)) keptGrams.push(grams(JSON.parse(l).prompt))
const fromBatch1 = keptGrams.length
const kept = [], dropped = { similar: 0, invalid: 0 }
for (const c of candidates) {
  if (validate(c).length) { dropped.invalid++; console.warn('invalid:', c.loc, c.date, c.kind, validate(c).join(', ')); continue }
  const g = grams(c.prompt)
  if (keptGrams.some(k => dice(g, k) >= SIMILARITY_LIMIT)) { dropped.similar++; continue }
  kept.push(c); keptGrams.push(g)
}

const rows = kept.map(c => ({
  intent_id: INTENT, label_kind: 'preference_pair', prompt: c.prompt, truth: c.truth, chosen: c.chosen, rejected: c.rejected,
  provenance: { source_kind: 'public_api', source_url: sourceUrl(c.lat, c.lon, c.date) },
}))
const file = path.join(OUT, MOCK ? 'mock-batch2-rows.jsonl' : 'batch2-rows.jsonl')
fs.writeFileSync(file, rows.map(r => JSON.stringify(r)).join('\n') + '\n')
fs.writeFileSync(path.join(OUT, MOCK ? 'mock-batch2-review.txt' : 'batch2-review.txt'),
  kept.map((c, i) => `#${i + 1} ${c.kind} ${c.loc} ${c.date} ${c.verified ? 'VERIFIED' : 'NOT verified'}\nQ: ${c.prompt}\nTRUTH: ${c.truth}\nGOOD: ${c.chosen}\nBAD: ${c.rejected}\n`).join('\n'))
const kinds = {}; for (const c of kept) kinds[c.kind] = (kinds[c.kind] || 0) + 1
console.log(`\n${rows.length} rows written to ${path.relative(DIR, file)}`)
console.log('  by kind:', Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(' · '))
console.log(`  verified ${kept.filter(c => c.verified).length} · not verified ${kept.filter(c => !c.verified).length} · cities ${new Set(kept.map(c => c.loc)).size}`)
console.log(`  dropped: ${dropped.similar} too similar (checked against ${fromBatch1} batch-1 prompts), ${dropped.invalid} invalid`)
if (MOCK) console.log('  MOCK DATA — for testing only, never upload this file.')
