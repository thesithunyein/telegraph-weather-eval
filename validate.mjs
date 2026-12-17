// Reference-validity check: compares the observation source used for the references
// (Open-Meteo historical archive, ERA5-based, local day) with NOAA NCEI GHCN-Daily
// weather-station records at the same place and dates. Writes VALIDATION.md.
//   node validate.mjs
import fs from 'node:fs'
import path from 'node:path'

const START = '2024-02-01', END = '2025-10-31'
const DIR = process.cwd()
const CACHE = path.join(DIR, 'cache-validate')
fs.mkdirSync(CACHE, { recursive: true })

// GHCN-Daily station id, name, latitude, longitude
const stations = [
  ['USW00094728', 'New York, Central Park', 40.779, -73.969],
  ['USW00012960', 'Houston, Bush Intercontinental', 29.980, -95.360],
  ['USW00003017', 'Denver International', 39.833, -104.658],
  ['USW00024233', 'Seattle-Tacoma', 47.444, -122.314],
  ['USW00023183', 'Phoenix Sky Harbor', 33.428, -112.004],
  ['USW00026411', 'Fairbanks International', 64.804, -147.876],
  ['USW00022521', 'Honolulu International', 21.324, -157.929],
  ['USW00012839', 'Miami International', 25.788, -80.317],
  ['USW00094846', "Chicago O'Hare", 41.960, -87.932],
  ['USW00013874', 'Atlanta Hartsfield-Jackson', 33.630, -84.442],
  ['USW00024229', 'Portland (Oregon) International', 45.596, -122.609],
  ['USW00014764', 'Portland (Maine) Jetport', 43.642, -70.304],
  ['ASN00066062', 'Sydney, Observatory Hill', -33.861, 151.205],
  ['ASN00014015', 'Darwin Airport', -12.424, 130.893],
  ['JA000047662', 'Tokyo', 35.690, 139.760],
  ['UKM00003772', 'London Heathrow', 51.478, -0.461],
  ['CA006158355', 'Toronto City', 43.667, -79.400],
]

async function getJson(url, file) {
  const cached = path.join(CACHE, file)
  if (fs.existsSync(cached)) return JSON.parse(fs.readFileSync(cached, 'utf8'))
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90_000) })
      if (res.ok) { const json = await res.json(); fs.writeFileSync(cached, JSON.stringify(json)); return json }
      console.warn(`  HTTP ${res.status} for ${file}, retry ${attempt}/5`)
    } catch (error) { console.warn(`  connection problem for ${file} (${error.cause?.code || error.name}), retry ${attempt}/5`) }
    await new Promise(r => setTimeout(r, 4000 * attempt))
  }
  return null
}

const band = mm => mm < 1 ? 'dry' : mm < 10 ? 'light' : mm < 30 ? 'moderate' : 'heavy'
const mean = a => a.reduce((x, y) => x + y, 0) / a.length
function corr(a, b) { const ma = mean(a), mb = mean(b); let s = 0, sa = 0, sb = 0; for (let i = 0; i < a.length; i++) { s += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2 } return s / Math.sqrt(sa * sb) }
const f1 = x => x.toFixed(1), f2 = x => x.toFixed(2), pct = x => (100 * x).toFixed(0) + '%'

const results = []
const all = { tmax: [], tmin: [], rainA: [], rainB: [], bands: [], wet: [] }
for (const [id, name, lat, lon] of stations) {
  process.stdout.write(`${name} … `)
  const noaa = await getJson('https://www.ncei.noaa.gov/access/services/data/v1?' + new URLSearchParams({
    dataset: 'daily-summaries', stations: id, startDate: START, endDate: END, dataTypes: 'PRCP,TMAX,TMIN', units: 'metric', format: 'json',
  }), `${id}.noaa.json`)
  const om = await getJson('https://archive-api.open-meteo.com/v1/archive?' + new URLSearchParams({
    latitude: lat, longitude: lon, start_date: START, end_date: END, timezone: 'auto', daily: 'precipitation_sum,temperature_2m_max,temperature_2m_min',
  }), `${id}.openmeteo.json`)
  if (!Array.isArray(noaa) || !noaa.length || !om?.daily) { console.log('no data, skipped'); results.push({ id, name, skipped: true }); continue }
  const byDay = new Map(om.daily.time.map((t, i) => [t, { p: om.daily.precipitation_sum[i], tx: om.daily.temperature_2m_max[i], tn: om.daily.temperature_2m_min[i] }]))
  const s = { tmax: [], tmin: [], rainA: [], rainB: [], bands: [], wet: [] }
  for (const row of noaa) {
    const o = byDay.get(row.DATE); if (!o) continue
    const num = v => (v === undefined || v === '' ? undefined : Number(v))
    const tx = num(row.TMAX), tn = num(row.TMIN), p = num(row.PRCP)
    if (tx !== undefined && o.tx != null) s.tmax.push(o.tx - tx)
    if (tn !== undefined && o.tn != null) s.tmin.push(o.tn - tn)
    if (p !== undefined && o.p != null) { s.rainA.push(o.p); s.rainB.push(p); s.bands.push(band(o.p) === band(p)); s.wet.push((o.p >= 1) === (p >= 1)) }
  }
  for (const k of Object.keys(all)) all[k].push(...s[k])
  const r = {
    id, name, days: Math.max(s.tmax.length, s.rainA.length),
    tmaxMae: s.tmax.length ? mean(s.tmax.map(Math.abs)) : NaN, tmaxBias: s.tmax.length ? mean(s.tmax) : NaN,
    tminMae: s.tmin.length ? mean(s.tmin.map(Math.abs)) : NaN,
    tmaxWithin2: s.tmax.length ? mean(s.tmax.map(d => Math.abs(d) <= 2 ? 1 : 0)) : NaN,
    rainCorr: s.rainA.length > 5 ? corr(s.rainA, s.rainB) : NaN,
    wetAgree: s.wet.length ? mean(s.wet.map(Number)) : NaN, bandAgree: s.bands.length ? mean(s.bands.map(Number)) : NaN,
  }
  results.push(r)
  console.log(`${r.days} days`)
}

const used = results.filter(r => !r.skipped)
const overall = {
  days: all.tmax.length, tmaxMae: mean(all.tmax.map(Math.abs)), tmaxBias: mean(all.tmax), tminMae: mean(all.tmin.map(Math.abs)),
  tmaxWithin2: mean(all.tmax.map(d => Math.abs(d) <= 2 ? 1 : 0)), rainCorr: corr(all.rainA, all.rainB),
  wetAgree: mean(all.wet.map(Number)), bandAgree: mean(all.bands.map(Number)),
}
const md = `# Reference validity: Open-Meteo archive vs NOAA weather stations

The references in this material use the Open-Meteo historical weather archive (ERA5-based reanalysis, local calendar day). To check that they are valid, this report compares that source with **NOAA NCEI GHCN-Daily** station observations at ${used.length} stations, ${START} to ${END}.

Generated by \`node validate.mjs\` on ${new Date().toISOString().slice(0, 10)}. Anyone can rerun it: both sources are public and need no key.

## Overall (${overall.days} station-days)

| Measure | Result |
|---|---|
| Daily high: mean absolute difference | ${f1(overall.tmaxMae)} °C (bias ${overall.tmaxBias >= 0 ? '+' : ''}${f1(overall.tmaxBias)} °C) |
| Daily high: days within ±2 °C | ${pct(overall.tmaxWithin2)} |
| Daily low: mean absolute difference | ${f1(overall.tminMae)} °C |
| Daily precipitation: correlation | ${f2(overall.rainCorr)} |
| Wet/dry day agreement (1 mm) | ${pct(overall.wetAgree)} |
| Same rain band (dry/light/moderate/heavy) | ${pct(overall.bandAgree)} |

## By station

| Station | GHCN id | Days | High MAE °C | High within ±2 °C | Low MAE °C | Rain corr. | Wet/dry agree | Same band |
|---|---|---|---|---|---|---|---|---|
${used.map(r => `| ${r.name} | ${r.id} | ${r.days} | ${f1(r.tmaxMae)} | ${pct(r.tmaxWithin2)} | ${f1(r.tminMae)} | ${f2(r.rainCorr)} | ${pct(r.wetAgree)} | ${pct(r.bandAgree)} |`).join('\n')}
${results.some(r => r.skipped) ? `\nSkipped (no NOAA data returned): ${results.filter(r => r.skipped).map(r => r.name).join(', ')}.\n` : ''}
## How to read this

- The material states its reference source in every \`truth\` and links the exact query in \`provenance.source_url\`, so each item is checkable.
- A gridded reanalysis and one rain gauge will not match every day: convective showers can miss a gauge, and some countries end their station day at 09:00 local or 06:00 UTC rather than midnight. That is why the questions use broad rain bands and a ±2 °C tolerance, and why every truth notes that a nearby gauge can differ.
- Questions about the *local* day, units, place names and snow are checked against the same source, so the comparison above covers their references too.
`
fs.writeFileSync(path.join(DIR, 'VALIDATION.md'), md)
console.log(`\nWrote VALIDATION.md (${used.length} stations, ${overall.days} station-days)`)
console.log(`  high MAE ${f1(overall.tmaxMae)} °C · within ±2 °C ${pct(overall.tmaxWithin2)} · rain corr ${f2(overall.rainCorr)} · wet/dry ${pct(overall.wetAgree)} · same band ${pct(overall.bandAgree)}`)
