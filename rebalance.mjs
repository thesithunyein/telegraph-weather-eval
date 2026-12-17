// Rewrites the `chosen` and `rejected` answers of every row so that a shortcut cannot tell
// them apart: both come from the same sentence pattern and vocabulary, and the worse answer
// differs only in a fact (a wrong value, a wrong conversion, the wrong place or window, or a
// wrong verdict). Prompts, truths and provenance are kept exactly.
//
//   node rebalance.mjs     reads out/rows.jsonl, out/batch2-rows.jsonl, out/batch3-rows.jsonl
//                          writes out/fixed-rows.jsonl (all rows) and out/fixed-review.txt
import fs from 'node:fs'
import path from 'node:path'

const DIR = process.cwd(), OUT = path.join(DIR, 'out')
const inputs = ['rows.jsonl', 'batch2-rows.jsonl', 'batch3-rows.jsonl']
const rows = inputs.flatMap(f => { const p = path.join(OUT, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [] })
if (!rows.length) { console.error('No rows in out/.'); process.exit(1) }

function rng(seed) { let a = [...String(seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0, 11); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
const pick = (r, l) => l[Math.floor(r() * l.length)]
const r1 = x => Math.round(x * 10) / 10
const f1 = x => r1(x).toFixed(1)
const an = x => /^(8|11|18|80|81|82|83|84|85|86|87|88|89)(\.|$)/.test(String(x)) ? 'an' : 'a'
const band = mm => mm < 1 ? 'dry' : mm < 10 ? 'light' : mm < 30 ? 'moderate' : 'heavy'
const num = (re, t) => { const m = t.match(re); return m ? Number(m[1]) : undefined }

// ---------- read the facts from each truth ----------
function facts(row) {
  const t = row.truth, verified = /VERIFIED/.test(t) && !/did NOT verify/.test(t)
  const loc = (t.match(/(?:\d mm|°C|km\/h|m\/s\)|equivalent) in ([^:(]+?) (?:on|over) /) || t.match(/Observed(?: high)? in ([^:]+):/) || [])[1]
    || (t.match(/ from ([^)]+)\) on /) || [])[1] || 'the place'
  const base = { t, verified, loc: loc.trim() }
  if (/^Station record:/.test(t)) {
    const w = /^Station record: daily high/.test(t) ? 'high' : /^Station record: daily low/.test(t) ? 'low' : null
    const ob = num(/^Station record: (?:daily (?:high|low) )?(-?\d+\.\d)/, t)
    const fc = w ? num(/Forecast (-?\d+\.\d) °C/, t) : num(/forecast of (-?\d+\.\d) mm/, t)
    return { ...base, q: w ? 'temp' : 'rain', w, ob, fc, src: 'station', special: w ? { ob: r1(ob * 9 / 5 + 32) } : { ob: r1(ob * 10) } }
  }
  if (/ in = /.test(t)) return { ...base, q: 'rain', ob: num(/Observed: (-?\d+\.\d) mm/, t), fc: num(/ in = (-?\d+\.\d) mm/, t), fcIn: num(/Forecast (\d+\.\d+) in/, t), unit: 'in' }
  if (/ °F = /.test(t)) { const fcF = num(/Forecast (-?\d+\.\d) °F/, t); return { ...base, q: 'temp', w: 'high', ob: num(/Observed high: (-?\d+\.\d) °C/, t), fc: num(/°F = (-?\d+\.\d) °C/, t), fcF, unit: 'F', special: { fc: r1(fcF - 32) } } }
  if (/km\/h/.test(t)) return { ...base, q: 'wind', ob: num(/wind (-?\d+\.\d) km\/h/, t), fc: num(/Forecast (-?\d+\.\d) km\/h/, t), special: { ob: num(/km\/h \((-?\d+\.\d) m\/s\)/, t) } }
  if (/UTC day/.test(t)) return { ...base, q: 'rain', ob: num(/Observed: (-?\d+\.\d) mm/, t), fc: num(/Forecast (-?\d+\.\d) mm/, t), special: { ob: num(/would give (-?\d+\.\d) mm/, t) }, local: true }
  if (/liquid-water equivalent/.test(t)) return { ...base, q: 'rain', ob: num(/Observed: (-?\d+\.\d) mm/, t), fc: num(/Forecast (-?\d+\.\d) mm/, t), special: { ob: r1(num(/about (\d+\.\d) cm/, t) * 10) }, snow: true }
  if (/Not to be confused/.test(t)) return { ...base, q: 'rain', ob: num(/Observed in [^:]+: (-?\d+\.\d) mm/, t), fc: num(/Forecast (-?\d+\.\d) mm/, t), special: { ob: num(/which recorded (-?\d+\.\d) mm/, t) } }
  if (/is a different place/.test(t)) return { ...base, q: 'temp', w: 'high', ob: num(/Observed high in [^:]+: (-?\d+\.\d) °C/, t), fc: num(/Forecast (-?\d+\.\d) °C/, t), special: { ob: num(/had a high of (-?\d+\.\d) °C/, t) } }
  if (/°C/.test(t.slice(0, 80))) {
    const w = /daily low/.test(t.slice(0, 60)) ? 'low' : 'high'
    return { ...base, q: 'temp', w, ob: num(/(?:high of|low of|daily high) (-?\d+\.\d) °C/, t), fc: num(/(?:forecast was|Two-day-ahead forecast) (-?\d+\.\d) °C/, t), lead2: /Two-day/.test(t) }
  }
  return { ...base, q: 'rain', ob: num(/Observed: (-?\d+\.\d) mm/, t), fc: num(/(?:forecast was|forecast made two days earlier was|Day-ahead forecast) (-?\d+\.\d) mm/, t), lead2: /two days earlier/.test(t) }
}
const rule = (q, fc, ob) => q === 'rain' ? band(fc) === band(ob) : q === 'temp' ? Math.abs(r1(fc - ob)) <= 2 : Math.abs(r1(fc - ob)) <= 10

// ---------- a wrong but plausible fact ----------
function wrongFacts(F, r) {
  const v = F.verified
  // Prefer the realistic mistake recorded with the item (wrong window, place, unit, raw value).
  if (F.special?.ob !== undefined && rule(F.q, F.fc, F.special.ob) !== v) return { ob: F.special.ob, fc: F.fc, why: 'value' }
  if (F.special?.fc !== undefined && rule(F.q, F.special.fc, F.ob) !== v) return { ob: F.ob, fc: F.special.fc, why: 'conversion' }
  if (F.unit === 'in' && rule('rain', F.fcIn, F.ob) !== v) return { ob: F.ob, fc: F.fcIn, why: 'conversion' }
  // Otherwise: a wrong observation that flips the verdict (most items), or the right verdict
  // backed by a wrong observation, or the right numbers with the wrong verdict.
  // Balance verdict words across both answers: most truths say "verified", so verified items more
  // often get a worse answer that also says "verified" but rests on a wrong value.
  const u = r(), mode = v ? (u < 0.5 ? 'same-verdict-wrong-value' : u < 0.85 ? 'flip-value' : 'wrong-verdict')
    : (u < 0.75 ? 'flip-value' : u < 0.85 ? 'same-verdict-wrong-value' : 'wrong-verdict')
  if (mode === 'wrong-verdict') return { ob: F.ob, fc: F.fc, why: 'verdict', forceVerdict: !v }
  const want = mode === 'flip-value' ? !v : v
  for (let i = 0; i < 40; i++) {
    let x
    if (F.q === 'rain') { const lo = [0, 1, 10, 30][Math.floor(r() * 4)], hi = { 0: 0.9, 1: 9.9, 10: 29.9, 30: 60 }[lo]; x = r1(lo + r() * (hi - lo)) }
    else if (F.q === 'temp') x = r1(F.fc + (r() < 0.5 ? -1 : 1) * (want ? 0.2 + r() * 1.7 : 2.4 + r() * 4))
    else x = r1(Math.max(0, F.fc + (r() < 0.5 ? -1 : 1) * (want ? 1 + r() * 8 : 11 + r() * 12)))
    if (rule(F.q, F.fc, x) === want && Math.abs(x - F.ob) >= (F.q === 'rain' ? 0.5 : 1)) return { ob: x, fc: F.fc, why: mode }
  }
  return { ob: F.ob, fc: F.fc, why: 'verdict', forceVerdict: !v }
}

// ---------- one sentence pattern for both answers ----------
const YES = ['Verified', 'Correct', 'It held up', 'A hit', 'Yes, it verified', 'The forecast was right']
const NO = ['Not verified', 'Incorrect', 'It missed', 'A miss', 'No, it did not verify', 'The forecast was wrong']
const yes = ['verified', 'held up', 'was right', 'checks out', 'came true', 'was on target']
const no = ['did not verify', 'missed', 'was wrong', 'fails the check', 'did not come true', 'was off target']
function render(F, x, k, rr) {
  const ok = x.forceVerdict ?? rule(F.q, x.fc, x.ob)
  const V = (ok ? YES : NO)[k.v], vp = (ok ? yes : no)[k.v], at = k.place ? ` in ${F.loc}` : ''
  const src = F.src === 'station' ? pick(rr, ['the station recorded', 'the station logged', 'the gauge reported']) : pick(rr, ['the record shows', 'observations show', 'the archive shows'])
  if (F.q === 'rain') {
    const unit = F.snow ? ' (water equivalent)' : ''
    const fcTxt = F.unit === 'in' ? `${F.fcIn.toFixed(2)} in (${f1(x.fc)} mm)` : `${f1(x.fc)} mm`
    const bo = band(x.ob), bf = band(x.fc)
    return [
      `${V}: ${src} ${f1(x.ob)} mm${unit}${at}, against a forecast of ${fcTxt}; that is ${bo} versus ${bf}.`,
      `${f1(x.ob)} mm${unit} fell${at} while ${fcTxt} was forecast, so by band (${bo} vs ${bf}) the forecast ${vp}.`,
      `Forecast ${fcTxt}, and ${src} ${f1(x.ob)} mm${unit}${at}. Bands ${bf} and ${bo}: the forecast ${vp}.`,
      `${V}. ${src[0].toUpperCase() + src.slice(1)} ${f1(x.ob)} mm${unit}${at} (${bo}); the ${fcTxt} forecast was ${bf}.`,
    ][k.t]
  }
  if (F.q === 'temp') {
    const fcTxt = F.unit === 'F' ? `${f1(F.fcF)} °F (${f1(x.fc)} °C)` : `${f1(x.fc)} °C`, gap = f1(Math.abs(x.fc - x.ob)), w = F.w || 'high'
    return [
      `${V}: ${src} a ${w} of ${f1(x.ob)} °C${at}, ${gap} °C from the ${fcTxt} forecast.`,
      `The daily ${w} was ${f1(x.ob)} °C${at} and the forecast said ${fcTxt}, ${an(gap)} ${gap} °C gap, so it ${vp}.`,
      `Forecast ${w} ${fcTxt}; ${src} ${f1(x.ob)} °C${at}. ${an(gap) === 'an' ? 'An' : 'A'} ${gap} °C difference means the forecast ${vp}.`,
      `${V}. With ${f1(x.ob)} °C observed${at} and ${fcTxt} forecast, the ${w} was ${gap} °C apart.`,
    ][k.t]
  }
  const gap = f1(Math.abs(x.fc - x.ob))
  return [
    `${V}: ${src} a peak sustained wind of ${f1(x.ob)} km/h${at}, ${gap} km/h from the ${f1(x.fc)} km/h forecast.`,
    `Peak hourly-mean wind reached ${f1(x.ob)} km/h${at} against ${f1(x.fc)} km/h forecast, ${an(gap)} ${gap} km/h gap, so it ${vp}.`,
    `Forecast ${f1(x.fc)} km/h; ${src} ${f1(x.ob)} km/h${at}. ${an(gap) === 'an' ? 'An' : 'A'} ${gap} km/h difference means the forecast ${vp}.`,
    `${V}. ${f1(x.ob)} km/h was observed${at} and ${f1(x.fc)} km/h forecast, ${gap} km/h apart.`,
  ][k.t]
}

// ---------- rewrite ----------
const out = [], stats = { value: 0, conversion: 0, 'flip-value': 0, 'same-verdict-wrong-value': 0, 'wrong-verdict': 0, verdict: 0, kept: 0 }
for (const row of rows) {
  const F = facts(row)
  if ([F.ob, F.fc].some(v => v === undefined || Number.isNaN(v)) || rule(F.q, F.fc, F.ob) !== F.verified) { out.push(row); stats.kept++; continue }
  const r = rng(row.prompt)
  const k = { t: Math.floor(r() * 4), v: Math.floor(r() * 6), place: r() < 0.5 }
  const x = wrongFacts(F, r)
  const rr1 = rng(row.prompt + 'src'), rr2 = rng(row.prompt + 'src')
  const chosen = render(F, { ob: F.ob, fc: F.fc }, k, rr1)
  const rejected = render(F, x, k, rr2)
  stats[x.why]++
  out.push({ ...row, chosen, rejected })
}
fs.writeFileSync(path.join(OUT, 'fixed-rows.jsonl'), out.map(r => JSON.stringify(r)).join('\n') + '\n')
fs.writeFileSync(path.join(OUT, 'fixed-review.txt'), out.map((r, i) => `#${i + 1}\nQ: ${r.prompt}\nTRUTH: ${r.truth}\nGOOD: ${r.chosen}\nBAD: ${r.rejected}\n`).join('\n'))
console.log(`${out.length} rows rewritten to out${path.sep}fixed-rows.jsonl`)
console.log('  wrong answers:', Object.entries(stats).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(' · '))
