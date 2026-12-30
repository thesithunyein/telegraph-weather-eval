// Generates shortcut-free preference pairs for WEATHER_FORECAST_GENERAL
// reusing real Open-Meteo and NOAA GHCN-Daily records from out/fixed-rows.jsonl.
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.cwd(), 'out')
const srcPath = path.join(OUT, 'fixed-rows.jsonl')
if (!fs.existsSync(srcPath)) { console.error('Missing out/fixed-rows.jsonl'); process.exit(1) }
const src = fs.readFileSync(srcPath, 'utf8').split('\n').filter(Boolean).map(JSON.parse)

const r1 = x => Math.round(x * 10) / 10
const f1 = x => r1(x).toFixed(1)
const band = mm => mm < 1 ? 'dry' : mm < 10 ? 'light rain' : mm < 30 ? 'moderate rain' : 'heavy rain'
const deg = '\u00b0'
const pm = '\u00b1'

function rng(seed) {
  let a = [...String(seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0, 17)
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
const pick = (r, l) => l[Math.floor(r() * l.length)]

function trigrams(s) {
  const n = '  ' + s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim() + '  '
  const set = new Set()
  for (let i = 0; i <= n.length - 3; i++) set.add(n.slice(i, i + 3))
  return set
}
function sim(a, b) {
  let inter = 0
  for (const g of a) if (b.has(g)) inter++
  return inter / (a.size + b.size - inter || 1)
}

function parseRow(row) {
  const p = row.prompt, t = row.truth
  const dateM = p.match(/(20\d{2}-\d{2}-\d{2})/) || t.match(/(20\d{2}-\d{2}-\d{2})/)
  const date = dateM ? dateM[1] : null
  if (!date) return null

  let place = (t.match(/in ([^()]+?) on \d{1,2} [A-Z][a-z]+ 20\d{2}/) || [])[1]
    || (t.match(/from ([^)]+?)\) on \d{1,2} [A-Z][a-z]+ 20\d{2}/) || [])[1]
    || (p.match(/for ([^:,]+?),? (?:on )?20\d{2}-\d{2}-\d{2}/) || [])[1]
    || (t.match(/Observed(?: high)? in ([^:]+):/) || [])[1]
  if (!place) return null
  place = place.trim().replace(/^the\s+/i, '')
  if (place.length < 3 || /^place$/i.test(place)) return null

  // Extract metric + forecast/observed values
  let kind = null, fc = null, ob = null
  if (/\bwind\b/i.test(t)) {
    kind = 'wind'
    ob = Number((t.match(/wind (-?\d+\.\d) km\/h/) || [])[1])
    fc = Number((t.match(/Forecast (-?\d+\.\d) km\/h/) || [])[1])
  } else if (/daily (?:high|low)|high of|low of|Observed high:/i.test(t)) {
    kind = /daily low|low of/i.test(t) ? 'low' : 'high'
    ob = Number((t.match(/(?:daily high|daily low|high of|low of|Observed high:) (-?\d+\.\d)/) || [])[1])
    fc = Number((t.match(/(?:forecast was|Two-day-ahead forecast|Forecast) (-?\d+\.\d) \u00b0C/) || [])[1])
    if (Number.isNaN(fc)) fc = Number((t.match(/\u00b0F = (-?\d+\.\d) \u00b0C/) || [])[1])
  } else if (/mm\b/.test(t)) {
    kind = 'rain'
    ob = Number((t.match(/(?:Observed:|Station record:|Observed in [^:]+:) (-?\d+\.\d) mm/) || [])[1])
    fc = Number((t.match(/(?:forecast was|forecast of|forecast made two days earlier was|Day-ahead forecast|Forecast) (-?\d+\.\d) mm/) || [])[1])
    if (Number.isNaN(fc)) fc = Number((t.match(/ in = (-?\d+\.\d) mm/) || [])[1])
  }
  if (!kind || Number.isNaN(ob) || Number.isNaN(fc)) return null
  return { kind, place, date, fc, ob, url: row.provenance?.source_url || '', isStation: /^Station record:/.test(t) }
}

const TARGET = 350
const kept = [], seenTri = [], seenNeg = new Set(), seenKey = new Set()

// Shuffle deterministically for diverse geography and metrics
const indexed = src.map((row, i) => ({ row, h: rng('fg-' + i)() })).sort((a, b) => a.h - b.h)

for (const { row } of indexed) {
  if (kept.length >= TARGET) break
  const d = parseRow(row)
  if (!d) continue
  const key = d.place.toLowerCase() + '|' + d.date + '|' + d.kind
  if (seenKey.has(key)) continue

  const r = rng(key + '-gen')
  let prompt, truth, chosen, rejected

  if (d.kind === 'rain') {
    const fcIn = (d.fc / 25.4).toFixed(2)
    const wrongMm = r1(d.fc < 1 ? d.fc + 12.4 + r() * 14 : d.fc < 10 ? 0.0 : d.fc < 30 ? 0.2 : 1.5 + r() * 3)
    const wrongIn = (wrongMm / 25.4).toFixed(2)
    const useIn = r() < 0.3
    prompt = pick(r, [
      `What is the rainfall forecast for ${d.place} on ${d.date}? Give the expected total in ${useIn ? 'inches (with mm)' : 'mm'} and the rain band.`,
      `Give a concise precipitation outlook for ${d.place} on ${d.date}, including the expected amount and category (dry, light, moderate, heavy).`,
      `Planning outdoor work in ${d.place} on ${d.date}: how much rain is projected in ${useIn ? 'inches' : 'mm'}, and which rain band does that fall in?`,
      `Forecast summary needed for ${d.place} (${d.date}): expected daily rainfall total and its intensity class.`,
    ])
    const bOk = band(d.fc), bBad = band(wrongMm)
    const amtOk = useIn ? `${fcIn} in (${f1(d.fc)} mm)` : `${f1(d.fc)} mm`
    const amtBad = useIn ? `${wrongIn} in (${f1(wrongMm)} mm)` : `${f1(wrongMm)} mm`
    truth = `Model day-ahead forecast for ${d.place} on ${d.date}: ${f1(d.fc)} mm (${fcIn} in), category ${bOk}. Reference observation for that day was ${f1(d.ob)} mm (${band(d.ob)}). Source: ${d.isStation ? 'NOAA GHCN-Daily + Open-Meteo' : 'Open-Meteo Previous Runs & Historical Archive'}.`
    const tpl = Math.floor(r() * 3)
    chosen = [
      `${d.place} (${d.date}) outlook: expect ${amtOk} of precipitation, placing it in the ${bOk} band.`,
      `Projected daily rain for ${d.place} on ${d.date} is ${amtOk}, which corresponds to ${bOk}.`,
      `For ${d.date} in ${d.place}, the expected rainfall total is ${amtOk} (${bOk} conditions).`,
    ][tpl]
    rejected = [
      `${d.place} (${d.date}) outlook: expect ${amtBad} of precipitation, placing it in the ${bBad} band.`,
      `Projected daily rain for ${d.place} on ${d.date} is ${amtBad}, which corresponds to ${bBad}.`,
      `For ${d.date} in ${d.place}, the expected rainfall total is ${amtBad} (${bBad} conditions).`,
    ][tpl]
  } else if (d.kind === 'high' || d.kind === 'low') {
    const label = d.kind === 'high' ? 'daily high' : 'daily low'
    const useF = r() < 0.35
    const fcF = r1(d.fc * 9 / 5 + 32)
    const errC = r1((r() < 0.5 ? -1 : 1) * (4.5 + r() * 5.5))
    const wrongC = r1(d.fc + errC)
    const wrongF = r1(wrongC * 9 / 5 + 32)
    const okTxt = useF ? `${f1(fcF)} ${deg}F (${f1(d.fc)} ${deg}C)` : `${f1(d.fc)} ${deg}C`
    const badTxt = useF ? `${f1(wrongF)} ${deg}F (${f1(wrongC)} ${deg}C)` : `${f1(wrongC)} ${deg}C`
    prompt = pick(r, [
      `What is the forecast ${label} temperature for ${d.place} on ${d.date}?${useF ? ' Please include Fahrenheit and Celsius.' : ''}`,
      `Provide the expected ${label} for ${d.place} on ${d.date} using ${useF ? 'degrees F (and C)' : 'Celsius'}.`,
      `Checking temperature guidance for ${d.place} on ${d.date}: what ${label} is projected?`,
      `For ${d.place} (${d.date}), give the forecast ${label} temperature${useF ? ' in ${deg}F and ${deg}C' : ' in ${deg}C'}.`,
    ]).replace(/\$\{deg\}/g, deg)
    truth = `Model day-ahead forecast ${label} for ${d.place} on ${d.date}: ${f1(d.fc)} ${deg}C (${f1(fcF)} ${deg}F). Recorded ${label} was ${f1(d.ob)} ${deg}C. Source: ${d.isStation ? 'NOAA GHCN-Daily + Open-Meteo' : 'Open-Meteo Previous Runs & Historical Archive'}.`
    const tpl = Math.floor(r() * 3)
    chosen = [
      `Forecast ${label} for ${d.place} on ${d.date}: ${okTxt} based on day-ahead model guidance.`,
      `Expect a ${label} around ${okTxt} in ${d.place} on ${d.date} (day-ahead forecast).`,
      `On ${d.date}, the projected ${label} in ${d.place} reaches ${okTxt}.`,
    ][tpl]
    rejected = [
      `Forecast ${label} for ${d.place} on ${d.date}: ${badTxt} based on day-ahead model guidance.`,
      `Expect a ${label} around ${badTxt} in ${d.place} on ${d.date} (day-ahead forecast).`,
      `On ${d.date}, the projected ${label} in ${d.place} reaches ${badTxt}.`,
    ][tpl]
  } else {
    // wind
    const wrongW = r1(Math.max(0, d.fc + (r() < 0.5 ? -1 : 1) * (13 + r() * 14)))
    prompt = pick(r, [
      `What peak sustained wind speed is forecast for ${d.place} on ${d.date} (in km/h)?`,
      `Give the expected peak hourly-mean 10 m wind in ${d.place} on ${d.date}.`,
      `Wind forecast check for ${d.place} (${d.date}): expected maximum sustained speed in km/h?`,
    ])
    truth = `Model forecast peak hourly-mean 10 m wind for ${d.place} on ${d.date}: ${f1(d.fc)} km/h. Recorded peak wind was ${f1(d.ob)} km/h. Source: Open-Meteo Previous Runs & Historical Archive.`
    const tpl = Math.floor(r() * 2)
    chosen = [
      `Expected peak sustained wind for ${d.place} on ${d.date} is ${f1(d.fc)} km/h.`,
      `${d.place} (${d.date}) wind outlook: peak hourly-mean 10 m wind around ${f1(d.fc)} km/h.`,
    ][tpl]
    rejected = [
      `Expected peak sustained wind for ${d.place} on ${d.date} is ${f1(wrongW)} km/h.`,
      `${d.place} (${d.date}) wind outlook: peak hourly-mean 10 m wind around ${f1(wrongW)} km/h.`,
    ][tpl]
  }

  if (prompt.length < 16 || prompt.length > 400 || truth.length > 700 || chosen === rejected) continue
  if (seenNeg.has(rejected)) continue
  const tri = trigrams(prompt)
  if (seenTri.some(g => sim(tri, g) >= 0.72)) continue

  seenKey.add(key); seenNeg.add(rejected); seenTri.push(tri)
  kept.push({
    intent_id: 'WEATHER_FORECAST_GENERAL',
    label_kind: 'preference_pair',
    prompt, truth, chosen, rejected,
    provenance: { source_kind: 'public_api', source_url: d.url }
  })
}

const outPath = path.join(OUT, 'forecast-general-rows.jsonl')
fs.writeFileSync(outPath, kept.map(x => JSON.stringify(x)).join('\n') + '\n', 'utf8')
const longer = kept.filter(x => x.chosen.length > x.rejected.length).length
const eq = kept.filter(x => x.chosen.length === x.rejected.length).length
const meanC = Math.round(kept.reduce((s, x) => s + x.chosen.length, 0) / (kept.length || 1))
const meanR = Math.round(kept.reduce((s, x) => s + x.rejected.length, 0) / (kept.length || 1))
console.log(`Wrote ${kept.length} pairs to out/forecast-general-rows.jsonl`)
console.log(`Unique neg: ${seenNeg.size}/${kept.length} (${(100*seenNeg.size/(kept.length||1)).toFixed(1)}%)`)
console.log(`Length: mean chosen ${meanC} / rejected ${meanR} chars | chosen longer: ${longer}, tied: ${eq}`)
console.log('By kind:', kept.reduce((m, x) => { const k = /wind/.test(x.truth) ? 'wind' : /daily high/.test(x.truth) ? 'high' : /daily low/.test(x.truth) ? 'low' : 'rain'; m[k] = (m[k]||0)+1; return m }, {}))
console.log('Sample 1:', JSON.stringify(kept[0], null, 2))
