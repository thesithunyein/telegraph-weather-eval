// Batch 3: station-referenced consensus items for WEATHER_FORECAST_VERIFY_GENERAL.
// The reference is what a real weather station recorded (NOAA NCEI GHCN-Daily), and an
// item is kept only when the station and the gridded reanalysis (ERA5 via Open-Meteo)
// give the same verdict. Forecasts are the archived day-ahead forecasts used in batch 2.
//
//   node build3.mjs   (after build2.mjs, which downloads the forecasts and ERA5 data)
import fs from 'node:fs'
import path from 'node:path'
import { allCities } from './cities2.mjs'

const INTENT = 'WEATHER_FORECAST_VERIFY_GENERAL'
const START = '2024-11-01', END = '2025-10-31'
const MAX_KM = 30
const DIR = process.cwd()
const CACHE2 = path.join(DIR, 'cache2'), CACHE3 = path.join(DIR, 'cache3'), OUT = path.join(DIR, 'out')
const SIMILARITY_LIMIT = 0.78
fs.mkdirSync(CACHE3, { recursive: true }); fs.mkdirSync(OUT, { recursive: true })
const GHCN = 'https://www.ncei.noaa.gov/pub/data/ghcn/daily/'
const ncei = (id, start = START, end = END) => 'https://www.ncei.noaa.gov/access/services/data/v1?' + new URLSearchParams({
  dataset: 'daily-summaries', stations: id, startDate: start, endDate: end, dataTypes: 'PRCP,TMAX,TMIN', units: 'metric', format: 'json',
})
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function download(url, file, as = 'json') {
  const cached = path.join(CACHE3, file)
  if (fs.existsSync(cached)) return as === 'json' ? JSON.parse(fs.readFileSync(cached, 'utf8')) : fs.readFileSync(cached, 'utf8')
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(180_000) })
      if (res.ok) { const text = await res.text(); if (as === 'json') JSON.parse(text); fs.writeFileSync(cached, text); return as === 'json' ? JSON.parse(text) : text }
      console.warn(`\n  HTTP ${res.status} for ${file}, retry ${attempt}/6`)
    } catch (error) { console.warn(`\n  connection problem for ${file} (${error.cause?.code || error.name}), retry ${attempt}/6`) }
    await sleep(5000 * attempt)
  }
  throw new Error(`Could not download ${url}\nCheck your internet, then run node build3.mjs again (finished parts are saved).`)
}

// ---------- 1. find the nearest suitable station for each place ----------
console.log('Downloading the GHCN-Daily station list and inventory (about 45 MB, once) …')
const stationsTxt = await download(GHCN + 'ghcnd-stations.txt', 'ghcnd-stations.txt', 'text')
const inventoryTxt = await download(GHCN + 'ghcnd-inventory.txt', 'ghcnd-inventory.txt', 'text')
const names = new Map(stationsTxt.split('\n').filter(l => l.length > 40).map(l => [l.slice(0, 11), l.slice(41, 71).trim()]))
const inv = new Map()
for (const l of inventoryTxt.split('\n')) {
  if (l.length < 45) continue
  const id = l.slice(0, 11), el = l.slice(31, 35), last = +l.slice(41, 45)
  if (!['PRCP', 'TMAX', 'TMIN'].includes(el) || last < 2025) continue
  const s = inv.get(id) || { id, lat: +l.slice(12, 20), lon: +l.slice(21, 30), els: new Set() }
  s.els.add(el); inv.set(id, s)
}
const complete = [...inv.values()].filter(s => s.els.size === 3)
const km = (a, b, c, d) => { const R = 6371, r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)) }
console.log(`${complete.length} stations report rain, high and low into 2025.\n`)

// ---------- 2. per place: station record + ERA5 + forecasts ----------
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d
function loadHourly(slug, kind) {
  const files = fs.existsSync(CACHE2) ? fs.readdirSync(CACHE2).filter(f => f.startsWith(`${slug}.${kind}.`) && /\.\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort() : []
  const h = { time: [] }
  for (const f of files) for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(CACHE2, f), 'utf8')).hourly || {})) h[k] = (h[k] || []).concat(v)
  const days = new Map(); h.time.forEach((t, i) => { const d = t.slice(0, 10); if (!days.has(d)) days.set(d, []); days.get(d).push(i) })
  return { h, days, ok: files.length > 0 }
}
const agg = (s, d, v, how) => { const ii = s.days.get(d); if (!ii || ii.length !== 24) return; const xs = ii.map(i => s.h[v]?.[i]); if (xs.some(x => x == null)) return; return how === 'sum' ? round(xs.reduce((a, b) => a + b, 0)) : how === 'max' ? round(Math.max(...xs)) : round(Math.min(...xs)) }

const places = []
let n = 0
for (const [loc, lat, lon] of allCities) {
  process.stdout.write(`[${++n}/${allCities.length}] ${loc} … `)
  const slug = loc.replace(/[^a-z0-9]+/gi, '_'), o = loadHourly(slug, 'o'), f = loadHourly(slug, 'f')
  if (!o.ok || !f.ok) { console.log('no batch-2 data here, run build2.mjs first'); continue }
  const near = complete.map(s => ({ ...s, km: km(lat, lon, s.lat, s.lon) })).filter(s => s.km <= MAX_KM).sort((a, b) => a.km - b.km).slice(0, 3)
  let chosen
  for (const s of near) {
    const rec = await download(ncei(s.id), `${s.id}.json`)
    const days = new Map((Array.isArray(rec) ? rec : []).filter(x => x.PRCP !== undefined && x.TMAX !== undefined && x.TMIN !== undefined && x.PRCP !== '' && x.TMAX !== '' && x.TMIN !== '').map(x => [x.DATE, { p: +x.PRCP, tx: +x.TMAX, tn: +x.TMIN }]))
    await sleep(400)
    if (days.size >= 200) { chosen = { ...s, name: names.get(s.id) || s.id, days }; break }
  }
  if (!chosen) { console.log(near.length ? 'nearby stations lack a full year, skipped' : `no station within ${MAX_KM} km, skipped`); continue }
  places.push({ loc, lat, lon, o, f, st: chosen })
  console.log(`${chosen.id} ${chosen.name} (${round(chosen.km)} km, ${chosen.days.size} days)`)
}

// ---------- 3. questions ----------
function rng(seed) { let a = [...String(seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0, 7); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
const pick = (r, l) => l[Math.floor(r() * l.length)]
const fmt = x => x.toFixed(1)
const band = mm => mm < 1 ? 'dry' : mm < 10 ? 'light' : mm < 30 ? 'moderate' : 'heavy'
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const human = iso => { const d = new Date(iso + 'T12:00Z'); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` }
const dateText = (r, iso) => { const d = new Date(iso + 'T12:00Z'), m = MONTHS[d.getUTCMonth()]; return pick(r, [iso, `${d.getUTCDate()} ${m} ${d.getUTCFullYear()}`, `${m} ${d.getUTCDate()}, ${d.getUTCFullYear()}`, `${m.slice(0, 3)} ${d.getUTCDate()} ${d.getUTCFullYear()}`]) }
const prev = iso => new Date(Date.parse(iso + 'T12:00Z') - 864e5).toISOString().slice(0, 10)
const RULES = ['bands dry <1 mm, light 1–<10, moderate 10–<30, heavy ≥30', 'the same rain band (cut-offs 1, 10 and 30 mm)', 'dry / light / moderate / heavy split at 1, 10 and 30 mm']
const CTX = ['', '', '', 'Crop insurance check: ', 'For our co-op records: ', 'Dispute with a supplier: ', 'Audit of a forecast vendor: ', 'Planning review: ', 'Harvest log: ', 'Field engineer asks: ', 'For a teaching example: ']
const stationLine = (s, loc) => `${s.name} (GHCN-Daily ${s.id}, ${fmt(s.km)} km from ${loc.split(',')[0]})`

function rainItem(r, P, date, fc, stv, era, prevStv) {
  const ctx = pick(r, CTX), d = dateText(r, date), rule = pick(r, RULES), ok = band(fc) === band(stv)
  const prompt = pick(r, [
    () => `${ctx}Yesterday's forecast called for ${fmt(fc)} mm of rain in ${P.loc} on ${d}. What did the weather station actually record, and did the forecast verify? Use ${rule}.`,
    () => `${ctx}The day-ahead forecast for ${P.loc} on ${d} was ${fmt(fc)} mm. What did the local station measure that day, and does the forecast verify (${rule})?`,
    () => `Station check for ${P.loc}, ${d}: a forecast issued the day before said ${fmt(fc)} mm of rain. ${ctx}Report the station's daily total and whether it verified by ${rule}.`,
    () => `${ctx}Did the ${fmt(fc)} mm rain forecast for ${P.loc} on ${d} (made one day ahead) hold up against what the weather station recorded? Judge by ${rule}.`,
    () => `Gauge versus forecast — ${P.loc}, ${d}. ${ctx}Predicted ${fmt(fc)} mm the evening before. What did the rain gauge at the official station collect, and is that a hit under ${rule}?`,
    () => `${ctx}I need the official observation, not a model: how much rain did the station serving ${P.loc} log on ${d}? The forecast had said ${fmt(fc)} mm. Verdict by ${rule}.`,
    () => `${P.loc}: ${fmt(fc)} mm forecast for ${d}. ${ctx}Compare with the GHCN station's 24-hour precipitation and say whether the call verified (${rule}).`,
    () => `${ctx}How wet was ${P.loc} on ${d} according to its weather station? A day earlier the outlook gave ${fmt(fc)} mm. Did it verify by ${rule}?`,
  ])()
  const truth = `Station record: ${fmt(stv)} mm at ${stationLine(P.st, P.loc)} on ${human(date)} (${date}). Gridded reanalysis for the city (ERA5 via Open-Meteo): ${fmt(era)} mm. Both are ${band(stv)}; the forecast of ${fmt(fc)} mm is ${band(fc)}, so it ${ok ? 'VERIFIED' : 'did NOT verify'}. Two independent sources agree on this verdict.`
  const chosen = `${ok ? 'Verified' : 'Not verified'}: the station recorded about ${fmt(stv)} mm (${band(stv)}) against a ${fmt(fc)} mm (${band(fc)}) forecast.`
  const raw = round(stv * 10), rawOk = band(raw) === band(fc), prevOk = prevStv !== undefined && band(prevStv) === band(fc)
  const options = []
  if (stv >= 0.1 && rawOk !== ok) options.push(`The station logged ${raw.toFixed(0)} for that day, so about ${raw.toFixed(0)} mm fell and the forecast ${rawOk ? 'verified' : 'did not verify'}.`) // GHCN raw tenths of mm read as mm
  if (prevStv !== undefined && prevOk !== ok) options.push(`The station recorded ${fmt(prevStv)} mm, so the forecast ${prevOk ? 'verified' : 'did not verify'}.`) // the previous day's record
  options.push(ok ? `It did not verify: ${fmt(stv)} mm is not ${fmt(fc)} mm.` : `It verified: ${fmt(fc)} and ${fmt(stv)} mm are close enough for a daily forecast.`)
  return { prompt, truth, chosen, rejected: pick(r, options), verified: ok, kind: 'station-rain' }
}

function tempItem(r, P, date, fc, stv, era, prevStv, which) {
  const ctx = pick(r, CTX), d = dateText(r, date), err = round(fc - stv), ok = Math.abs(err) <= 2
  const w = which === 'tx' ? 'high' : 'low', long = which === 'tx' ? 'maximum' : 'minimum'
  const prompt = pick(r, [
    () => `${ctx}The day-ahead forecast ${w} for ${P.loc} on ${d} was ${fmt(fc)} °C. What ${long} temperature did the weather station record, and was the forecast within ±2 °C?`,
    () => `What did the station in ${P.loc} record as the daily ${w} on ${d}? ${ctx}The forecast made a day earlier said ${fmt(fc)} °C; did it verify (±2 °C)?`,
    () => `${ctx}Check a forecast against the station record: ${P.loc}, ${d}, forecast ${w} ${fmt(fc)} °C (one day ahead). Verified if within 2 °C.`,
    () => `Official thermometer check: ${P.loc} on ${d}. ${ctx}Forecast daily ${w} ${fmt(fc)} °C issued the day before. Station reading and a ±2 °C verdict, please.`,
    () => `${ctx}Not a model value — what ${w} did the observing station for ${P.loc} log on ${d}? Compare with the ${fmt(fc)} °C day-ahead forecast (tolerance 2 °C).`,
    () => `${P.loc}, ${d}: was the ${fmt(fc)} °C forecast ${w} right according to the weather station? ${ctx}Allow 2 °C either way.`,
  ])()
  const truth = `Station record: daily ${w} ${fmt(stv)} °C at ${stationLine(P.st, P.loc)} on ${human(date)} (${date}). Gridded reanalysis for the city: ${fmt(era)} °C. Forecast ${fmt(fc)} °C, error ${err > 0 ? '+' : ''}${fmt(err)} °C against the station, so with ±2 °C it ${ok ? 'VERIFIED' : 'did NOT verify'}; the reanalysis gives the same verdict.`
  const chosen = `${ok ? 'Verified' : 'Not verified'}: the station's ${w} was about ${fmt(stv)} °C, ${fmt(Math.abs(err))} °C from the ${fmt(fc)} °C forecast.`
  const f = round(stv * 9 / 5 + 32), fOk = Math.abs(fc - f) <= 2, prevOk = prevStv !== undefined && Math.abs(fc - prevStv) <= 2
  const options = []
  if (prevStv !== undefined && prevOk !== ok) options.push(`The station's ${w} was ${fmt(prevStv)} °C, so the forecast ${prevOk ? 'verified' : 'did not verify'}.`)
  if (ok && !fOk) options.push(`The station recorded ${fmt(f)}°, which is far from ${fmt(fc)} °C, so the forecast did not verify.`) // °F value compared with °C
  if (ok) options.push(`It did not verify: the station's ${w} of ${fmt(stv)} °C differs from ${fmt(fc)} °C.`)
  else options.push(`It verified: ${fmt(Math.abs(err))} °C is within normal forecast error.`)
  const rejected = pick(r, options)
  return { prompt, truth, chosen, rejected, verified: ok, kind: which === 'tx' ? 'station-high' : 'station-low' }
}

const candidates = []
for (const P of places) {
  const r = rng(P.loc + '#3'), order = [...P.st.days.keys()].filter(d => d >= START && d <= END).map(d => [r(), d]).sort((a, b) => a[0] - b[0]).map(x => x[1])
  const used = new Set()
  const take = (count, make) => { let k = 0; for (const d of order) { if (k >= count) break; if (used.has(d)) continue; const item = make(d); if (item) { used.add(d); candidates.push({ ...item, P, date: d }); k++ } } }
  const v = d => {
    const s = P.st.days.get(d), fp = agg(P.f, d, 'precipitation_previous_day1', 'sum'), ftx = agg(P.f, d, 'temperature_2m_previous_day1', 'max'), ftn = agg(P.f, d, 'temperature_2m_previous_day1', 'min')
    const ep = agg(P.o, d, 'precipitation', 'sum'), etx = agg(P.o, d, 'temperature_2m', 'max'), etn = agg(P.o, d, 'temperature_2m', 'min')
    if ([fp, ftx, ftn, ep, etx, etn].some(x => x === undefined)) return
    return { s, fp, ftx, ftn, ep, etx, etn, p: P.st.days.get(prev(d)) }
  }
  // Rain: station and reanalysis must agree on the verdict, and on wet/dry.
  const rainOk = (x, want) => x && (x.s.p >= 1 || x.fp >= 1) && (band(x.fp) === band(x.s.p)) === want && (band(x.fp) === band(x.ep)) === want && (x.s.p >= 1) === (x.ep >= 1)
  take(2, d => { const x = v(d); return rainOk(x, true) && rainItem(r, P, d, x.fp, x.s.p, x.ep, x.p?.p) })
  take(2, d => { const x = v(d); return rainOk(x, false) && rainItem(r, P, d, x.fp, x.s.p, x.ep, x.p?.p) })
  // Temperature: both sources give the same ±2 °C verdict, and the station is not right on the limit.
  const tOk = (fc, st, era) => { const a = round(Math.abs(fc - st)), b = round(Math.abs(fc - era)); return (a <= 2) === (b <= 2) && Math.abs(a - 2) >= 0.3 && Math.abs(b - 2) >= 0.3 }
  take(1, d => { const x = v(d); return x && tOk(x.ftx, x.s.tx, x.etx) && round(Math.abs(x.ftx - x.s.tx)) <= 2 && tempItem(r, P, d, x.ftx, x.s.tx, x.etx, x.p?.tx, 'tx') })
  take(1, d => { const x = v(d); return x && tOk(x.ftx, x.s.tx, x.etx) && round(Math.abs(x.ftx - x.s.tx)) > 2 && tempItem(r, P, d, x.ftx, x.s.tx, x.etx, x.p?.tx, 'tx') })
  take(1, d => { const x = v(d); return x && tOk(x.ftn, x.s.tn, x.etn) && tempItem(r, P, d, x.ftn, x.s.tn, x.etn, x.p?.tn, 'tn') })
}

// ---------- 4. de-duplicate, validate, write ----------
function grams(s) { s = s.toLowerCase().replace(/\s+/g, ' '); const g = new Map(); for (let i = 0; i < s.length - 2; i++) { const k = s.slice(i, i + 3); g.set(k, (g.get(k) || 0) + 1) } return g }
function dice(a, b) { let i = 0, na = 0, nb = 0; for (const v of a.values()) na += v; for (const v of b.values()) nb += v; for (const [k, v] of a) i += Math.min(v, b.get(k) || 0); return 2 * i / (na + nb) }
const keptGrams = []
for (const f of ['rows.jsonl', 'batch2-rows.jsonl']) { const p = path.join(OUT, f); if (fs.existsSync(p)) for (const l of fs.readFileSync(p, 'utf8').split('\n').filter(Boolean)) keptGrams.push(grams(JSON.parse(l).prompt)) }
const before = keptGrams.length, kept = [], dropped = { similar: 0, invalid: 0 }
for (const c of candidates) {
  const bad = c.prompt.length > 400 || c.truth.length > 700 || c.chosen === c.rejected || !/\d/.test(c.chosen)
  if (bad) { dropped.invalid++; continue }
  const g = grams(c.prompt)
  if (keptGrams.some(k => dice(g, k) >= SIMILARITY_LIMIT)) { dropped.similar++; continue }
  kept.push(c); keptGrams.push(g)
}
const rows = kept.map(c => ({
  intent_id: INTENT, label_kind: 'preference_pair', prompt: c.prompt, truth: c.truth, chosen: c.chosen, rejected: c.rejected,
  provenance: { source_kind: 'public_api', source_url: ncei(c.P.st.id, c.date, c.date) },
}))
fs.writeFileSync(path.join(OUT, 'batch3-rows.jsonl'), rows.map(x => JSON.stringify(x)).join('\n') + '\n')
fs.writeFileSync(path.join(OUT, 'batch3-review.txt'), kept.map((c, i) => `#${i + 1} ${c.kind} ${c.P.loc} ${c.date} ${c.verified ? 'VERIFIED' : 'NOT verified'}\nQ: ${c.prompt}\nTRUTH: ${c.truth}\nGOOD: ${c.chosen}\nBAD: ${c.rejected}\n`).join('\n'))
fs.writeFileSync(path.join(OUT, 'batch3-stations.json'), JSON.stringify(places.map(P => ({ place: P.loc, station: P.st.id, name: P.st.name, km: round(P.st.km), lat: P.st.lat, lon: P.st.lon })), null, 2))
const kinds = {}; for (const c of kept) kinds[c.kind] = (kinds[c.kind] || 0) + 1
console.log(`\n${rows.length} rows written to out${path.sep}batch3-rows.jsonl`)
console.log(`  stations used: ${places.length} of ${allCities.length} places (within ${MAX_KM} km)`)
console.log('  by kind:', Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(' · '))
console.log(`  verified ${kept.filter(c => c.verified).length} · not verified ${kept.filter(c => !c.verified).length}`)
console.log(`  dropped: ${dropped.similar} too similar (checked against ${before} earlier prompts), ${dropped.invalid} invalid`)
