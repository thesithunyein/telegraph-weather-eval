// Signs and uploads evaluation rows to the Telegraph testnet eval pool.
//
//   node submit.mjs --limit 10          upload the first 10 rows (do this first)
//   node submit.mjs --offset 10         upload the rest
//   node submit.mjs --dry-run           show what would be sent, upload nothing
//   node submit.mjs --status            show how your rows were judged
//   node submit.mjs --file out/batch2-rows.jsonl --limit 10   upload from another file
//
// Needs EVAL_PRIVATE_KEY in a .env file next to this script (see .env.example).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { privateKeyToAccount } from 'viem/accounts'

const args0 = process.argv.slice(2)
const arg0 = (n, d) => { const i = args0.indexOf(n); return i >= 0 ? args0[i + 1] : d }
const INTENT = arg0('--intent', 'WEATHER_FORECAST_VERIFY_GENERAL')
const CHAIN_ID = 11155111
const DIR = process.cwd()
const args = process.argv.slice(2)
const arg = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback }

const env = Object.fromEntries((fs.existsSync(path.join(DIR, '.env')) ? fs.readFileSync(path.join(DIR, '.env'), 'utf8') : '')
  .split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#') && l.includes('='))
  .map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]))
const NODE = (env.NODE_URL || 'https://devnode.telegraphprotocol.com').replace(/\/$/, '')
const key = env.EVAL_PRIVATE_KEY
if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) {
  console.error('Put EVAL_PRIVATE_KEY=0x... (64 hex characters) in the .env file. See .env.example.')
  process.exit(1)
}
const account = privateKeyToAccount(key)
console.log('Submitter address:', account.address)

if (args.includes('--status')) {
  for (const url of [
    `${NODE}/api/evalpool/submissions/mine?` + new URLSearchParams({ submitter: account.address, intent_id: INTENT }),
    `${NODE}/api/evalpool/status?` + new URLSearchParams({ intent_id: INTENT }),
  ]) {
    const res = await fetch(url)
    console.log(`\nGET ${url}\nHTTP ${res.status}`)
    const text = await res.text()
    try { summarise(JSON.parse(text)) } catch { console.log(text.slice(0, 3000)) }
  }
  process.exit(0)
}

function summarise(json) {
  const list = Array.isArray(json) ? json : json.rows || json.submissions || json.items
  if (!Array.isArray(list)) return console.log(JSON.stringify(json, null, 2).slice(0, 3000))
  const counts = {}
  for (const row of list) { const k = [row.state, row.reason || row.reason_code].filter(Boolean).join(' / ') || 'unknown'; counts[k] = (counts[k] || 0) + 1 }
  console.log(`${list.length} rows:`, counts)
}

const file = path.resolve(arg('--file', path.join(DIR, 'out', 'rows.jsonl')))
if (/mock/i.test(path.basename(file))) { console.error('Refusing to upload mock (fake) data.'); process.exit(1) }
const all = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
const offset = Number(arg('--offset', 0)), limit = Number(arg('--limit', all.length))
const lines = all.slice(offset, offset + limit)
if (!lines.length) { console.error('No rows selected.'); process.exit(1) }
for (const l of lines) JSON.parse(l) // stop on a broken line before signing

const body = lines.join('\n') + '\n'
const bodyHash = crypto.createHash('sha256').update(body, 'utf8').digest('hex')
const nonce = crypto.randomUUID()
const message = ['Telegraph eval-pool submission v1', `intent_id: ${INTENT}`, `body_sha256: ${bodyHash}`, `nonce: ${nonce}`, `chain_id: ${CHAIN_ID}`].join('\n')
const url = `${NODE}/api/evalpool/submissions?` + new URLSearchParams({ intent_id: INTENT, submitter: account.address })

console.log(`Rows ${offset + 1}–${offset + lines.length} of ${all.length} from ${path.basename(file)} (${Buffer.byteLength(body)} bytes)`)
if (args.includes('--dry-run')) { console.log('\nDry run. Message that would be signed:\n' + message + '\n\nPOST ' + url); process.exit(0) }

const signature = await account.signMessage({ message })
const res = await fetch(url, {
  method: 'POST', body,
  headers: { 'Content-Type': 'application/x-ndjson', 'X-Evalpool-Signature': signature, 'X-Evalpool-Nonce': nonce },
})
console.log(`HTTP ${res.status}`)
console.log((await res.text()).slice(0, 4000))
if (res.ok) {
  const log = path.join(DIR, 'out', 'uploads.log')
  fs.appendFileSync(log, `${new Date().toISOString()} file ${path.basename(file)} rows ${offset + 1}-${offset + lines.length} body_sha256 ${bodyHash} HTTP ${res.status}\n`)
  console.log('\nSaved a record in out/uploads.log. Check results later with: node submit.mjs --status')
}
