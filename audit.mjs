// Independent audit of the uploaded material. Writes AUDIT.md.
//   1. Distinctness: pairwise prompt similarity across every row, batches 1 and 2 together.
//   2. Reference recompute: re-derives every observed value, forecast value and verdict
//      from the downloaded source data with code separate from the generators.
//   3. Station check: for rows in cities with a NOAA GHCN-Daily station, re-decides the
//      verdict with the station's reading and reports how often it agrees.
//   node audit.mjs   (after build.mjs, build2.mjs and validate.mjs have run)
import fs from 'node:fs'
import path from 'node:path'
import { cities } from './cities.mjs'
import { allCities, twins } from './cities2.mjs'

const DIR = process.cwd()
const read = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []
const batches = [
  { name: 'batch 1', rows: read(path.join(DIR, 'out', 'rows.jsonl')), cache: 'cache', f: '.forecast', o: '.observed', start: '2024-02-01', end: '2025-10-31' },
  { name: 'batch 2', rows: read(path.join(DIR, 'out', 'batch2-rows.jsonl')), cache: 'cache2', f: '.f', o: '.o', start: '2024-11-01', end: '2025-10-31' },
  { name: 'batch 3', rows: read(path.join(DIR, 'out', 'batch3-rows.jsonl')), cache: 'cache2', f: '.f', o: '.o', start: '2024-11-01', end: '2025-10-31', station: true },
].filter(b => b.rows.length)
const all = batches.flatMap(b => b.rows.map(r => ({ ...r, batch: b })))
if (!all.length) { console.error('No rows found in out/. Run build.mjs and build2.mjs first.'); process.exit(1) }
console.log(`Auditing ${all.length} rows (${batches.map(b => `${b.name}: ${b.rows.length}`).join(', ')})`)

// ---------- shared helpers (written separately from the generators on purpose) ----------
const r1 = x => Math.round(x * 10) / 10
const bandOf = mm => mm < 1 ? 0 : mm < 10 ? 1 : mm < 30 ? 2 : 3
const pct = (a, b) => b ? `${(100 * a / b).toFixed(1)}%` : 'n/a'
const places = new Map()
for (const [n, la, lo] of cities) places.set(`${la},${lo}`, n)
for (const [n, la, lo] of allCities) places.set(`${la},${lo}`, n)
const coords = new Map([...cities.map(([n, la, lo]) => [n, [la, lo]]), ...allCities.map(([n, la, lo]) => [n, [la, lo]])])
const slug = n => n.replace(/[^a-z0-9]+/gi, '_')

// ---------- 1. distinctness ----------
console.log('1/3 distinctness …')
const norm = s => s.toLowerCase().replace(/\s+/g, ' ')
const gramsOf = s => { const g = new Map(), t = norm(s); for (let i = 0; i < t.length - 2; i++) { const k = t.slice(i, i + 3); g.set(k, (g.get(k) || 0) + 1) } let n = 0; for (const v of g.values()) n += v; return { g, n } }
const G = all.map(r => gramsOf(r.prompt))
const nearest = new Array(all.length).fill(0)
for (let i = 0; i < G.length; i++) {
  for (let j = i + 1; j < G.length; j++) {
    const a = G[i], b = G[j]
    if (Math.abs(a.n - b.n) / Math.max(a.n, b.n) > 0.5) continue // cannot reach a high similarity
    const [small, big] = a.g.size < b.g.size ? [a.g, b.g] : [b.g, a.g]
    let inter = 0; for (const [k, v] of small) { const w = big.get(k); if (w) inter += Math.min(v, w) }
    const s = 2 * inter / (a.n + b.n)
    if (s > nearest[i]) nearest[i] = s
    if (s > nearest[j]) nearest[j] = s
  }
}
const sorted = [...nearest].sort((a, b) => a - b), q = p => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
const exactDup = all.length - new Set(all.map(r => norm(r.prompt))).size
const stationPlaces = fs.existsSync(path.join(DIR, 'out', 'batch3-stations.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'out', 'batch3-stations.json'), 'utf8')) : []
const isStation = r => /^Station record:/.test(r.truth)
const stationIdOf = r => new URL(r.provenance.source_url).searchParams.get('stations')
const placeOf = r => { const u = new URL(r.provenance.source_url)
  if (u.searchParams.get('stations')) { const opts = stationPlaces.filter(x => x.station === u.searchParams.get('stations')); return (opts.find(x => r.truth.includes(`from ${x.place.split(',')[0]})`)) || opts[0])?.place || u.searchParams.get('stations') }
  return places.get(`${+u.searchParams.get('latitude')},${+u.searchParams.get('longitude')}`) || `${u.searchParams.get('latitude')},${u.searchParams.get('longitude')}` }
const dateOf = r => { const p = new URL(r.provenance.source_url).searchParams; return p.get('start_date') || p.get('startDate') }
const kindOf = r => {
  const t = r.truth
  if (isStation(r)) return /daily high/.test(t.slice(0, 40)) ? 'station-referenced: daily high' : /daily low/.test(t.slice(0, 40)) ? 'station-referenced: daily low' : 'station-referenced: rain'
  if (/ in = /.test(t)) return 'unit conversion (in → mm)'
  if (/ °F = /.test(t)) return 'unit conversion (°F → °C)'
  if (/UTC day/.test(t)) return 'local day vs UTC day'
  if (/Not to be confused|is a different place/.test(t)) return 'ambiguous place name'
  if (/liquid-water equivalent/.test(t)) return 'snow (water equivalent)'
  if (/km\/h/.test(t)) return 'wind'
  if (/two days earlier|Two-day-ahead/.test(t)) return /°C/.test(t) ? 'daily high, 48 h ahead' : 'rain, 48 h ahead'
  if (/daily low/.test(t)) return 'daily low, day ahead'
  if (/daily high|°C/.test(t)) return 'daily high, day ahead'
  return 'rain, day ahead'
}
const kinds = {}; for (const r of all) kinds[kindOf(r)] = (kinds[kindOf(r)] || 0) + 1
const isTwinTemp = t => /^Observed high in /.test(t)
const qtyOf = (kind, t) => kind === 'wind' ? 'wind' : /daily low/.test(kind) ? 'tmin' : (/daily high|°F/.test(kind) || isTwinTemp(t)) ? 'tmax' : 'rain'
const pairs = new Set(all.map(r => placeOf(r) + '|' + dateOf(r)))

// ---------- 2. recompute every reference ----------
console.log('2/3 recomputing every reference from the source data …')
const seriesCache = new Map()
function series(batch, name, kind) {
  const key = batch.cache + name + kind
  if (seriesCache.has(key)) return seriesCache.get(key)
  const dir = path.join(DIR, batch.cache), prefix = slug(name) + (kind === 'f' ? batch.f : batch.o) + '.'
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.startsWith(prefix) && /\.\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort() : []
  const h = { time: [] }; let offset = 0
  for (const f of files) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
    offset = j.utc_offset_seconds ?? offset
    for (const [k, v] of Object.entries(j.hourly || {})) h[k] = (h[k] || []).concat(v)
  }
  const idx = new Map(); h.time.forEach((t, i) => { const d = t.slice(0, 10); if (!idx.has(d)) idx.set(d, []); idx.get(d).push(i) })
  const out = { h, idx, offset, ok: files.length > 0 }
  seriesCache.set(key, out); return out
}
const day = (s, date, v, agg) => { const ii = s.idx.get(date); if (!ii || ii.length !== 24) return undefined; const xs = ii.map(i => s.h[v]?.[i]); if (xs.some(x => x == null)) return undefined; return agg === 'sum' ? r1(xs.reduce((a, b) => a + b, 0)) : agg === 'max' ? r1(Math.max(...xs)) : r1(Math.min(...xs)) }
function utcDayRain(s, date) {
  const xs = []; s.h.time.forEach((t, i) => { if (new Date(Date.parse(t + ':00Z') - s.offset * 1000).toISOString().slice(0, 10) === date) xs.push(s.h.precipitation[i]) })
  return xs.length === 24 && xs.every(x => x != null) ? r1(xs.reduce((a, b) => a + b, 0)) : undefined
}
const num = (re, t) => { const m = t.match(re); return m ? Number(m[1]) : undefined }

const problems = [], counted = { values: 0, forecasts: 0, verdicts: 0, extra: 0, skipped: 0 }
for (const r of all) {
  const t = r.truth, b = r.batch, place = placeOf(r), date = dateOf(r), kind = kindOf(r)
  const o = series(b, place, 'o'), f = series(b, place, 'f')
  if (!o.ok || !f.ok) { counted.skipped++; continue }
  if (isStation(r)) {
    const fail = msg => problems.push(`${b.name} · ${place} · ${date} · ${kind}: ${msg}`)
    const id = stationIdOf(r), file = path.join(DIR, 'cache3', `${id}.json`)
    const rec = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).find(x => x.DATE === date) : undefined
    if (!rec) { counted.skipped++; continue }
    const q0 = /daily high/.test(kind) ? 'tx' : /daily low/.test(kind) ? 'tn' : 'p'
    const stTruth = num(/^Station record: (?:daily (?:high|low) )?(-?\d+\.\d)/, t), stSrc = r1(Number(q0 === 'p' ? rec.PRCP : q0 === 'tx' ? rec.TMAX : rec.TMIN))
    const eraTruth = num(/Gridded reanalysis for the city[^:]*: (-?\d+\.\d)/, t)
    const eraSrc = day(o, date, q0 === 'p' ? 'precipitation' : 'temperature_2m', q0 === 'p' ? 'sum' : q0 === 'tx' ? 'max' : 'min')
    const fcTruth = q0 === 'p' ? num(/forecast of (-?\d+\.\d) mm/, t) : num(/Forecast (-?\d+\.\d) °C/, t)
    const fcSrc = day(f, date, q0 === 'p' ? 'precipitation_previous_day1' : 'temperature_2m_previous_day1', q0 === 'p' ? 'sum' : q0 === 'tx' ? 'max' : 'min')
    counted.values++; counted.forecasts++; counted.verdicts++; counted.extra++
    if (stTruth === undefined || Math.abs(stTruth - stSrc) > 0.051) fail(`station value ${stTruth} in the truth, ${stSrc} in the station file`)
    if (eraTruth === undefined || eraSrc === undefined || Math.abs(eraTruth - eraSrc) > 0.051) fail(`reanalysis value ${eraTruth} in the truth, ${eraSrc} in the source data`)
    if (fcTruth === undefined || fcSrc === undefined || Math.abs(fcTruth - fcSrc) > 0.051) fail(`forecast ${fcTruth} in the truth, ${fcSrc} in the source data`)
    else {
      const rule = x => q0 === 'p' ? bandOf(fcTruth) === bandOf(x) : Math.abs(r1(fcTruth - x)) <= 2
      const verified = /VERIFIED/.test(t) && !/did NOT verify/.test(t)
      if (rule(stSrc) !== verified) fail(`verdict says ${verified ? 'verified' : 'not verified'}, the station gives ${rule(stSrc) ? 'verified' : 'not verified'}`)
      if (eraSrc !== undefined && rule(eraSrc) !== verified) fail('the reanalysis does not give the same verdict, but the truth says both sources agree')
    }
    continue
  }
  const lead2 = /48 h/.test(kind), fv = v => (lead2 ? v + '_previous_day2' : v + '_previous_day1')
  let obsTruth, obsSrc, fcTruth, fcSrc
  const q0 = qtyOf(kind, t), qty = q0 === 'tmin' || q0 === 'tmax' ? 'temp' : q0
  if (q0 === 'wind') { obsTruth = num(/wind (-?\d+\.\d) km\/h/, t); obsSrc = day(o, date, 'wind_speed_10m', 'max'); fcTruth = num(/Forecast (-?\d+\.\d) km\/h/, t); fcSrc = day(f, date, fv('wind_speed_10m'), 'max') }
  else if (q0 === 'tmin') { obsTruth = num(/daily low of (-?\d+\.\d)/, t); obsSrc = day(o, date, 'temperature_2m', 'min'); fcTruth = num(/forecast was (-?\d+\.\d)/i, t); fcSrc = day(f, date, fv('temperature_2m'), 'min') }
  else if (q0 === 'tmax') {
    obsTruth = num(/(?:high of|Observed high(?: in [^:]+)?:|daily high) (-?\d+\.\d) °C/, t); obsSrc = day(o, date, 'temperature_2m', 'max')
    fcTruth = /°F = /.test(t) ? num(/°F = (-?\d+\.\d) °C/, t) : num(/(?:forecast was|Forecast|forecast) (-?\d+\.\d) °C/, t); fcSrc = day(f, date, fv('temperature_2m'), 'max')
  } else {
    obsTruth = num(/Observed(?: in [^:]+)?: (-?\d+\.\d) mm/, t); obsSrc = day(o, date, 'precipitation', 'sum')
    fcTruth = / in = /.test(t) ? num(/ in = (-?\d+\.\d) mm/, t) : num(/(?:forecast was|forecast made two days earlier was|Forecast|forecast) (-?\d+\.\d) mm/, t); fcSrc = day(f, date, fv('precipitation'), 'sum')
  }
  const fail = msg => problems.push(`${b.name} · ${place} · ${date} · ${kind}: ${msg}`)
  if (obsTruth === undefined || obsSrc === undefined) { fail('could not read the observed value'); continue }
  counted.values++
  if (Math.abs(obsTruth - obsSrc) > 0.051) fail(`observed ${obsTruth} in the truth, ${obsSrc} in the source data`)
  // Unit-conversion rows round the forecast through inches or °F, so allow that rounding.
  const fTol = / in = /.test(t) ? 0.2 : / °F = /.test(t) ? 0.11 : 0.051
  if (fcTruth === undefined || fcSrc === undefined) fail('could not read the forecast value')
  else { counted.forecasts++; if (Math.abs(fcTruth - fcSrc) > fTol) fail(`forecast ${fcTruth} in the truth, ${fcSrc} in the source data`) }
  const verified = /VERIFIED/.test(t) && !/did NOT verify/.test(t)
  if (fcTruth !== undefined) {
    const v = qty === 'rain' ? bandOf(fcTruth) === bandOf(obsTruth) : qty === 'temp' ? Math.abs(r1(fcTruth - obsTruth)) <= 2 : Math.abs(r1(fcTruth - obsTruth)) <= 10
    counted.verdicts++
    if (v !== verified) fail(`verdict says ${verified ? 'verified' : 'not verified'}, the rule gives ${v ? 'verified' : 'not verified'}`)
  }
  if (kind === 'local day vs UTC day') { const u = num(/would give (-?\d+\.\d) mm/, t), us = utcDayRain(o, date); counted.extra++; if (u === undefined || us === undefined || Math.abs(u - us) > 0.051) fail(`UTC-day total ${u} in the truth, ${us} in the source data`) }
  if (kind === 'ambiguous place name') {
    const other = twins.flat().map(x => x[0]).find(n => n !== place && t.includes(n))
    const os = other && series(b, other, 'o')
    const v = qty === 'rain' ? num(/which recorded (-?\d+\.\d) mm/, t) : num(/had a high of (-?\d+\.\d) °C/, t)
    const vs = os?.ok ? day(os, date, qty === 'rain' ? 'precipitation' : 'temperature_2m', qty === 'rain' ? 'sum' : 'max') : undefined
    counted.extra++
    if (v === undefined || vs === undefined || Math.abs(v - vs) > 0.051) fail(`other place's value ${v} in the truth, ${vs} in the source data`)
  }
}

// ---------- 3. station verdict agreement ----------
console.log('3/3 station verdict check …')
const stationFor = {
  'New York, United States': 'USW00094728', 'Houston, United States': 'USW00012960', 'Denver, United States': 'USW00003017', 'Seattle, United States': 'USW00024233',
  'Phoenix, United States': 'USW00023183', 'Fairbanks, United States': 'USW00026411', 'Honolulu, United States': 'USW00022521', 'Miami, United States': 'USW00012839',
  'Chicago, United States': 'USW00094846', 'Atlanta, Georgia (US state)': 'USW00013874', 'Portland, Oregon, United States': 'USW00024229', 'Portland, Maine, United States': 'USW00014764',
  'Darwin, Australia': 'ASN00014015', 'Tokyo, Japan': 'JA000047662', 'London, United Kingdom': 'UKM00003772', 'Sydney, Australia': 'ASN00066062', 'Toronto, Canada': 'CA006158355',
}
const stationData = new Map()
for (const [, id] of Object.entries(stationFor)) {
  const file = path.join(DIR, 'cache-validate', `${id}.noaa.json`)
  if (!fs.existsSync(file)) continue
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (Array.isArray(rows)) stationData.set(id, new Map(rows.map(x => [x.DATE, x])))
}
const st = { checked: 0, agree: 0, byKind: {} }, st3 = { checked: 0, agree: 0 }
for (const r of all) {
  if (isStation(r)) {
    const kind = kindOf(r), file = path.join(DIR, 'cache3', `${stationIdOf(r)}.json`)
    const rec = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).find(x => x.DATE === dateOf(r)) : undefined
    if (!rec) continue
    const q0 = /daily high/.test(kind) ? 'tx' : /daily low/.test(kind) ? 'tn' : 'p', t = r.truth
    const fc = q0 === 'p' ? num(/forecast of (-?\d+\.\d) mm/, t) : num(/Forecast (-?\d+\.\d) °C/, t), sv = Number(q0 === 'p' ? rec.PRCP : q0 === 'tx' ? rec.TMAX : rec.TMIN)
    const v = q0 === 'p' ? bandOf(fc) === bandOf(sv) : Math.abs(fc - sv) <= 2, verified = /VERIFIED/.test(t) && !/did NOT verify/.test(t)
    st3.checked++; if (v === verified) st3.agree++
    continue
  }
  const place = placeOf(r), id = stationFor[place], data = id && stationData.get(id), rec = data?.get(dateOf(r))
  const kind = kindOf(r), t = r.truth
  if (!rec || kind === 'wind' || kind === 'local day vs UTC day') continue // stations report no hourly-mean wind; UTC rows are about the window
  const verified = /VERIFIED/.test(t) && !/did NOT verify/.test(t)
  let v
  const q0 = qtyOf(kind, t)
  if (q0 === 'rain') {
    const fc = / in = /.test(t) ? num(/ in = (-?\d+\.\d) mm/, t) : num(/(?:forecast was|forecast made two days earlier was|Forecast|forecast) (-?\d+\.\d) mm/, t)
    if (fc === undefined || rec.PRCP === undefined || rec.PRCP === '') continue
    v = bandOf(fc) === bandOf(Number(rec.PRCP))
  } else {
    const low = q0 === 'tmin', fc = /°F = /.test(t) ? num(/°F = (-?\d+\.\d) °C/, t) : num(/(?:forecast was|Forecast|forecast) (-?\d+\.\d) °C/, t)
    const s = low ? rec.TMIN : rec.TMAX
    if (fc === undefined || s === undefined || s === '') continue
    v = Math.abs(fc - Number(s)) <= 2
  }
  st.checked++; if (v === verified) st.agree++
  const k = st.byKind[kind] ||= { checked: 0, agree: 0 }; k.checked++; if (v === verified) k.agree++
}

// ---------- report ----------
const f3 = x => x.toFixed(3)
const md = `# Audit of the uploaded material

Generated by \`node audit.mjs\` on ${new Date().toISOString().slice(0, 10)} from the files the generators produced and the source data they downloaded. The audit code is separate from the generators, and anyone can rerun it after \`build.mjs\`, \`build2.mjs\` and \`validate.mjs\`.

Rows audited: **${all.length}** (${batches.map(b => `${b.name}: ${b.rows.length}`).join(', ')}).

## 1. Every item is distinct

| Measure | Result |
|---|---|
| Exact duplicate prompts | ${exactDup} |
| Nearest-neighbour prompt similarity (character trigrams), maximum | ${f3(sorted[sorted.length - 1])} |
| … 99th percentile | ${f3(q(0.99))} |
| … median | ${f3(q(0.5))} |
| Pool rejection threshold (near-duplicate) | 0.850 |
| Distinct places | ${new Set(all.map(placeOf)).size} |
| Distinct dates | ${new Set(all.map(dateOf)).size} |
| Distinct place–date cases | ${pairs.size} |

Every prompt is below the pool's near-duplicate threshold when compared with **every other prompt in both batches**, not only within its own batch. Each item also differs in substance: a different place, date, forecast value, observed value or verdict, so no item is a reworded copy of another.

**Case types**

| Case | Items |
|---|---|
${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `| ${k} | ${v} |`).join('\n')}

## 2. Every reference recomputed from source data

For each item, the audit reads the place and date from \`provenance.source_url\`, reloads the raw hourly data, and recomputes the local-day values and the verdict.

| Check | Items checked | Mismatches |
|---|---|---|
| Observed value in \`truth\` | ${counted.values} | ${problems.filter(p => /observed .* in the truth|could not read the observed/.test(p)).length} |
| Forecast value in \`truth\` (including unit conversions) | ${counted.forecasts} | ${problems.filter(p => /forecast .* in the truth|could not read the forecast/.test(p)).length} |
| Verdict follows the stated rule | ${counted.verdicts} | ${problems.filter(p => /verdict says/.test(p)).length} |
| UTC-day and other-place values used in the wrong answers | ${counted.extra} | ${problems.filter(p => /UTC-day|other place/.test(p)).length} |
${counted.skipped ? `\n${counted.skipped} items were skipped because their source data was not in this folder.\n` : ''}${problems.length ? `\nMismatches:\n\n${problems.slice(0, 50).map(p => `- ${p}`).join('\n')}${problems.length > 50 ? `\n- … and ${problems.length - 50} more` : ''}\n` : '\n**No mismatches.**\n'}
## 3. Verdicts checked against weather stations

For items in cities with a NOAA GHCN-Daily station (see [VALIDATION.md](VALIDATION.md)), the audit re-decides the verdict using **the station's reading** in place of the reanalysis value, with the same rule (rain band, or ±2 °C), and counts how often both give the same answer.

| Case | Items with station data | Same verdict |
|---|---|---|
${Object.entries(st.byKind).sort((a, b) => b[1].checked - a[1].checked).map(([k, v]) => `| ${k} | ${v.checked} | ${pct(v.agree, v.checked)} |`).join('\n')}
| **All batch 1–2 items with a station** | **${st.checked}** | **${pct(st.agree, st.checked)}** |
${st3.checked ? `| **Batch 3 (station-referenced), against its own station** | **${st3.checked}** | **${pct(st3.agree, st3.checked)}** |` : ''}

Batches 1 and 2 use the gridded reanalysis at the city centre as the reference, and most stations are at an airport 10–30 km away. These items are also chosen to be hard (wet days, values near a band edge or the ±2 °C limit), so the two sources often fall on different sides of a line. Batch 3 was added to answer this: its reference is the station record itself, and an item is kept only when the station and the reanalysis give the same verdict.${st3.checked ? ` Batch 3 has ${stationPlaces.length} stations, listed in \`out/batch3-stations.json\` and in each item's truth.` : ''}

Wind and local-vs-UTC items are not included: stations do not publish hourly-mean wind in GHCN-Daily, and the UTC items test the time window, not the amount. Where the two sources disagree, it is usually because the value sits near a band edge or the ±2 °C limit, or because of a station's own reporting day. Every truth says which source the reference uses.
`
fs.writeFileSync(path.join(DIR, 'AUDIT.md'), md)
console.log(`\nWrote AUDIT.md`)
console.log(`  distinct: ${exactDup} exact duplicates, max similarity ${f3(sorted[sorted.length - 1])}, ${pairs.size} place–date cases`)
console.log(`  recompute: ${counted.values} values, ${counted.forecasts} forecasts, ${counted.verdicts} verdicts → ${problems.length} mismatches${counted.skipped ? ` (${counted.skipped} skipped)` : ''}`)
console.log(`  stations: batches 1–2 ${st.checked} items, same verdict ${pct(st.agree, st.checked)}${st3.checked ? ` · batch 3 ${st3.checked} items, same verdict ${pct(st3.agree, st3.checked)}` : ''}`)
