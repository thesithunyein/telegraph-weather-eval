# Weather forecast verification: evaluation pool material

Evaluation material for the Telegraph intent **`WEATHER_FORECAST_VERIFY_GENERAL`**, Season II Part 2, **Mission 06: Resources & Agriculture** ([issue #194](https://github.com/telegraphprotocol/bounties/issues/194)).

Each item is a **preference pair**. It contains a real verification question, a reference answer (`truth`) taken from observed data, a correct answer (`chosen`) and a realistic wrong answer (`rejected`). Judges and adapters learn to prefer the answer that is right about **what was actually observed** and **whether the forecast verified**.

- **Submitter wallet (v2, active, linked to Anjoman):** `0x7A35f63F81357DaDE2cff8f5699b935786Aa9Da2`
- **Superseded v1 wallet (historical):** `0x1f533803076313E1f7F0c3CDf7c1b14621FcfD89` (replaced by v2 after maintainer confirmation on Discord: "hey you can just resubmit, thanks")
- **Contribution inventory (v2):** 985 distinct preference pairs (`out/fixed-rows.jsonl`), 11 signed NDJSON batches, all `HTTP 200` / `signed: true` / `duplicate: 0` / `rejected: 0` (queued in `material_check_pending`, `activation_epoch: 308`)
- **Batches and IDs:** [BATCHES.md](BATCHES.md)
- **Reference validity vs NOAA stations:** [VALIDATION.md](VALIDATION.md)
- **Independent audit (distinctness, every reference recomputed, station verdict check):** [AUDIT.md](AUDIT.md)
- **Shortcut check with Telegraph's own dataset gate (version 1 failed, version 2 passes):** [GATE.md](GATE.md)

## What the material covers

| Case | What it tests | Typical wrong answer |
|---|---|---|
| Forecast–outcome, day ahead (batch 1) | Rain band and ±2 °C high/low checks, 42 cities, Feb 2024 – Oct 2025 | Wrong verdict, invented number, vague answer with no number |
| Two days ahead (48 h) | The same checks for a longer lead time | Wrong verdict, or "can't be verified" |
| Wind | Peak hourly-mean 10 m wind, ±10 km/h | m/s value read as km/h |
| **Unit conversion: inches** | Forecast in inches, observations in mm | Inches treated as millimetres |
| **Unit conversion: °F** | Forecast in °F, observations in °C | °F compared with °C directly, or the conversion done wrong |
| **Ambiguous places** | Paris FR/TX, Georgia country/state, Portland OR/ME, San Jose CR/CA, Valencia ES/VE, Cordoba AR/ES, Hyderabad IN/PK, Perth AU/UK, Kingston JM/CA, Santiago CL/DO | The other place's observation |
| **Local day vs UTC day** | Non-hour and non-DST offsets: Yangon +6:30, Kathmandu +5:45, Darwin +9:30, Tehran +3:30, Kabul +4:30, Apia +13, Kiritimati +14, Nuku Hiva −9:30, Honolulu −10 | The UTC-day total |
| **Snow** | Precipitation as liquid-water equivalent | Snow depth in cm read as mm |
| **Station-referenced (batch 3)** | The reference is what the nearest NOAA GHCN-Daily station recorded, as in the intent's example ("what did stations actually record?"). An item is kept only when the station and the reanalysis give the same verdict | The raw GHCN value in tenths of mm read as mm, the previous day's record, °F read as °C, or a wrong verdict |
| **Hard climates** | Monsoon (Mawsynram, Sittwe, Chittagong), deserts (Calama, Phoenix, Dubai, Khartoum), polar (Longyearbyen, Nuuk, Yakutsk, Fairbanks), equatorial and highland cities | "It's a desert, so it was dry", or a wrong amount |

In total there are about 110 places on every continent, including 9 in Myanmar. Verified and not-verified cases are mixed, so always answering "yes" fails.

## Data sources and licences

- **Forecasts:** [Open-Meteo Previous Runs API](https://open-meteo.com/en/docs/previous-runs-api) (`*_previous_day1`, `*_previous_day2`, best-match model), aggregated to local calendar days.
- **Station observations (batch 3 references):** NOAA NCEI [GHCN-Daily](https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily), the nearest station within 30 km reporting rain, high and low (public domain). The station list for each place is written to `out/batch3-stations.json`, and every batch-3 truth names its station ID.
- **Observations (batch 1–2 references):** [Open-Meteo Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api) (ERA5-based reanalysis), aggregated the same way. Every item's `provenance.source_url` is the exact query for its place and date.
- **Validation:** NOAA NCEI [GHCN-Daily](https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily) station records (public domain).
- Open-Meteo data is licensed under **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)**: weather data by Open-Meteo.com. The code in this repository is MIT licensed ([LICENSE](LICENSE)).

## Reproduce

You need Node.js 20 or newer. No API keys are needed to build.

```sh
npm install
node build.mjs        # batch 1 → out/rows.jsonl (+ out/review.txt)
node build2.mjs       # batch 2 → out/batch2-rows.jsonl (+ out/batch2-review.txt), de-duplicated against batch 1
node build3.mjs       # batch 3 → out/batch3-rows.jsonl: station-referenced consensus items (uses batch-2 downloads)
node validate.mjs     # writes VALIDATION.md
node audit.mjs        # writes AUDIT.md: distinctness, recompute of every reference, station verdict check
node rebalance.mjs    # version 2 answers: same pattern and length for good and bad answers → out/fixed-rows.jsonl (see GATE.md)
```

Downloads are cached, so a run that stops can be restarted. `node build.mjs --mock` and `node build2.mjs --mock` run offline with fake data, to test the pipeline only.

The output is deterministic: the same downloads always give the same rows, because dates and wording are chosen by seeded random numbers.

## Quality checks built in

- Every row passes the documented pool checks: prompt 16–400 characters (the judge reads the first 400), truth at most 700 characters, `chosen` ≠ `rejected`, and `chosen` contains a number.
- Near-duplicates are removed: prompts with a character-trigram similarity of 0.78 or more to any kept prompt, batch 1 included, are dropped. The pool rejects at 0.85.
- In each `rejected` answer, the verdict is wrong, a number contradicts the reference, or the answer gives no usable figure. A consistency checker confirmed this for every row.
- **No shortcuts:** in version 2 the good and bad answers share one sentence pattern, length and vocabulary. The worse answer differs only in a fact: a wrong value, unit conversion, place, time window or verdict. Telegraph's own dataset gate passes it: "pick the longer answer" 54%, bag-of-words probe 59%, 100% unique wrong answers, 0% train/test leakage. Version 1 failed that gate, and both results are in [GATE.md](GATE.md).
- `audit.mjs` re-derives every observed value, forecast value and verdict from the raw hourly data with code separate from the generators, and checks every prompt against every other prompt in both batches. It was tested by planting wrong values and a flipped verdict, and it flagged each one. See [AUDIT.md](AUDIT.md).
- Rain uses broad bands and temperature uses ±2 °C, so the gap between a reanalysis grid and a single gauge does not flip the reference verdict. See [VALIDATION.md](VALIDATION.md).

## Upload (contributor only)

Version 2 (`out/fixed-rows.jsonl`, built by `rebalance.mjs`) is the sole active submitted material. Every batch is signed with the Anjoman-linked submitter wallet (`0x7A35f63F81357DaDE2cff8f5699b935786Aa9Da2`).

```sh
cp .env.example .env                                         # add the submitter wallet key; never commit .env
node rebalance.mjs                                           # writes out/fixed-rows.jsonl (985 shortcut-free v2 pairs)
node submit.mjs --file out/fixed-rows.jsonl --limit 10       # test batch
node submit.mjs --file out/fixed-rows.jsonl --offset 10 --limit 100   # upload remaining rows in 100-row chunks
node submit.mjs --status                                     # inspect pool and material_check status
```

## Limitations

- Batch 1–2 references are reanalysis values at the city centre, not one station's reading. Station agreement is reported in VALIDATION.md and AUDIT.md. Batch 3 uses station records, and keeps only items where both sources agree.
- Questions are generated from templates with many wordings and are de-duplicated, but they are not hand-written.
- Wind references are hourly-mean wind, not gusts. Snow references are water equivalent, and snow depth is mentioned only as a distractor.
- The rows are **not published** here, so the evaluation set can't leak. Reviewers can regenerate them, or request the files privately.

## Telegraph MCP usage

The mission request was made through `@telegraphprotocol/telegraph-protocol-mcp` v2.4.0 over MCP stdio, using `telegraph_find_intents`, `telegraph_intent`, `telegraph_find_miners` and `telegraph_ask_miner`, for `WEATHER_FORECAST_VERIFY_GENERAL`, Yangon, 2026-12-16. It was answered by miner `zk-wxobs` for $0.01, with receipt `0xee28c192107a82008c9a54adc9b22aaae5082996db3c5fb2e3b89fd470b0b3a0`. The evidence is in [issue #194](https://github.com/telegraphprotocol/bounties/issues/194).
