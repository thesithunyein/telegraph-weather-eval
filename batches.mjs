// Writes BATCHES.md from out/uploads.log: each signed upload batch with its row count
// and body SHA-256 (the batch ID the network recorded), plus the pool's current status.
//   node batches.mjs
import fs from 'node:fs'
import path from 'node:path'
import { privateKeyToAccount } from 'viem/accounts'

const DIR = process.cwd()
const INTENT = 'WEATHER_FORECAST_VERIFY_GENERAL'
const env = Object.fromEntries((fs.existsSync(path.join(DIR, '.env')) ? fs.readFileSync(path.join(DIR, '.env'), 'utf8') : '')
  .split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#') && l.includes('=')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]))
const NODE = (env.NODE_URL || 'https://devnode.telegraphprotocol.com').replace(/\/$/, '')
const address = env.EVAL_PRIVATE_KEY ? privateKeyToAccount(env.EVAL_PRIVATE_KEY).address : '(set EVAL_PRIVATE_KEY in .env)'

const log = fs.existsSync(path.join(DIR, 'out', 'uploads.log')) ? fs.readFileSync(path.join(DIR, 'out', 'uploads.log'), 'utf8').trim().split('\n') : []
const batches = log.map(line => {
  const m = line.match(/^(\S+)(?: file (\S+))? rows (\d+)-(\d+) body_sha256 ([0-9a-f]{64}) HTTP (\d+)/)
  return m && { at: m[1], file: m[2] || 'rows.jsonl', from: +m[3], to: +m[4], count: +m[4] - +m[3] + 1, hash: m[5], http: m[6] }
}).filter(Boolean)

let status = ''
try {
  const res = await fetch(`${NODE}/api/evalpool/status?` + new URLSearchParams({ intent_id: INTENT }))
  const s = await res.json()
  status = `Pool status for ${INTENT} on ${new Date().toISOString().slice(0, 10)}: ${JSON.stringify(s.by_state)}, ${s.submitters} submitters (all contributors, not only this one).`
} catch { status = 'Pool status could not be read when this file was generated.' }

const total = batches.filter(b => b.http === '200').reduce((n, b) => n + b.count, 0)
const md = `# Upload batches

Intent: \`${INTENT}\` · Submitter: \`${address}\` · Network: Telegraph testnet (${NODE})

Each batch was signed by the submitter wallet (EIP-191) and uploaded as NDJSON. The batch ID is the SHA-256 of the exact uploaded body, which is what the signature covers.

| # | Uploaded (UTC) | Source file | Rows | Count | Batch ID (body SHA-256) | HTTP |
|---|---|---|---|---|---|---|
${batches.map((b, i) => `| ${i + 1} | ${b.at.replace('T', ' ').slice(0, 19)} | ${b.file} | ${b.from}–${b.to} | ${b.count} | \`${b.hash}\` | ${b.http} |`).join('\n')}

**Total uploaded: ${total} rows.**

${status}

The rows themselves are not published here, to keep evaluation material from leaking into training data. Reviewers can regenerate them with \`node build.mjs\` and \`node build2.mjs\`, or ask for the files through the private review path.
`
fs.writeFileSync(path.join(DIR, 'BATCHES.md'), md)
console.log(`Wrote BATCHES.md: ${batches.length} batches, ${total} rows.`)
