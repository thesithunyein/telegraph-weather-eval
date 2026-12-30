# Upload batches

Intent: `WEATHER_FORECAST_VERIFY_GENERAL` · Network: Telegraph testnet (`https://devnode.telegraphprotocol.com`)

Each batch was signed by the submitter wallet (EIP-191) and uploaded as NDJSON. The batch ID is the SHA-256 of the exact uploaded body, which is what the signature covers.

## Active submission: v2 (`out/fixed-rows.jsonl`, shortcut-free)

Submitter (linked to Anjoman): `0x7A35f63F81357DaDE2cff8f5699b935786Aa9Da2`

Following maintainer confirmation on Discord ("hey you can just resubmit, thanks"), all 985 shortcut-free v2 pairs from `rebalance.mjs` were signed and uploaded on 2026-12-30 UTC. Every chunk returned `HTTP 200`, `signed: true`, `duplicate: 0`, and `rejected: 0`. Rows are queued in `material_check_pending`.

| # | Uploaded (UTC) | Source file | Rows | Count | Batch ID (body SHA-256) | HTTP | Status |
|---|---|---|---|---|---|---|---|
| 1 | 2026-12-30 06:41:54 | fixed-rows.jsonl | 1-10 | 10 | `2e4b9025faf95feac55691ba540547751432e87d524bd6410c63f8b984f25fbc` | 200 | accepted (`material_check`: 6 complete, 4 needs_review, 0 rejected) |
| 2 | 2026-12-30 06:43:07 | fixed-rows.jsonl | 11-110 | 100 | `2d53751d99f97e63af8220e2961622ecdde23f449cee73272e6946c13ad10746` | 200 | accepted (`material_check`: 6 complete, 10 needs_review, 84 pending) |
| 3 | 2026-12-30 06:43:12 | fixed-rows.jsonl | 111-210 | 100 | `81d437ab97356d6842f6315517bdfc08a46e4353149193cc0d74c543a215297e` | 200 | accepted (`material_check_pending`) |
| 4 | 2026-12-30 06:43:17 | fixed-rows.jsonl | 211-310 | 100 | `caf209a4a5ed02a85f48a73860e2f266a8985e196a585c260fee2e03d0dd348e` | 200 | accepted (`material_check_pending`) |
| 5 | 2026-12-30 06:43:21 | fixed-rows.jsonl | 311-410 | 100 | `4779c747c39c6d476b4dbd24993f8d21171d5757cdc12eba44d0dc1a214103e4` | 200 | accepted (`material_check_pending`) |
| 6 | 2026-12-30 06:43:26 | fixed-rows.jsonl | 411-510 | 100 | `cebb311889f78fe9705833029564808bf5c716c3d0a6d5a6e00980a183a8796c` | 200 | accepted (`material_check_pending`) |
| 7 | 2026-12-30 06:43:31 | fixed-rows.jsonl | 511-610 | 100 | `a716b86883df266c866033536cf8579fcabd8fdae13038b1b9a30f140771bb3a` | 200 | accepted (`material_check_pending`) |
| 8 | 2026-12-30 06:43:35 | fixed-rows.jsonl | 611-710 | 100 | `a769f46ee1abc08aee092e1858a6582b3a2e9c69c037fcfea4856b53e8df28a` | 200 | accepted (`material_check_pending`) |
| 9 | 2026-12-30 06:43:43 | fixed-rows.jsonl | 711-810 | 100 | `2a81d5f352bf98fbd2a7dc089295d29677f83d66b1c15045de24c9b8434ed71e` | 200 | accepted (`material_check_pending`) |
| 10 | 2026-12-30 06:43:48 | fixed-rows.jsonl | 811-910 | 100 | `5208fc91a063b930008b52bd844307fa8ae3e26cdf270a02cb48f85f41695936` | 200 | accepted (`material_check_pending`) |
| 11 | 2026-12-30 06:43:53 | fixed-rows.jsonl | 911-985 | 75 | `00747da7cab1bf9b76b95633b5954b3f5c6d4895b6130a5aa67c407cd147cfb3` | 200 | accepted (`material_check_pending`) |

**Total v2 uploaded: 985 distinct rows (11 unique batches, 0 rejected, 0 duplicates on initial upload).**

Note: batch 1 (rows 1-10, identical SHA-256 `2e4b9025...`) was accidentally sent twice (`06:41:54Z` and `06:42:33Z`); the server handled duplicate cases cleanly (`superseded: 12` across the pool).

Pool status for `WEATHER_FORECAST_VERIFY_GENERAL` on 2026-12-30 UTC (all contributors, not only this one): `{"admitted":250,"eligible":11008,"quarantine":9950,"rejected":173,"superseded":12}`, 24 submitters (23 eligible), `corpus_version: a4b9d7e416103528710385857c52259bf8e6eb30242b920f7d3b87677a78d44f`, `activation_epoch: 308`.

## Active submission: `WEATHER_FORECAST_GENERAL` (`out/forecast-general-rows.jsonl`)

Submitter (linked to Anjoman): `0x7A35f63F81357DaDE2cff8f5699b935786Aa9Da2`

Complementary second Intent reusing the verified Open-Meteo and NOAA GHCN-Daily records (`build-forecast-general.mjs`, `rain 118 / high 153 / low 40 / wind 39`, `unique neg 350/350 (100.0%)`, mean length `96/96 chars`, trigram dedupe `< 0.72`). Every chunk returned `HTTP 200`, `signed: true`, `duplicate: 0`, and `rejected: 0`.

| # | Uploaded (UTC) | Source file | Rows | Count | Batch ID (body SHA-256) | HTTP | Status |
|---|---|---|---|---|---|---|---|
| 1 | 2026-12-30 07:05:38 | forecast-general-rows.jsonl | 1-10 | 10 | `d6e5b50a1c92e9c90ce5ee0b2c9cdc66c4b49635be70c6842a96b84964068309` | 200 | accepted (`material_check_pending`) |
| 2 | 2026-12-30 07:06:01 | forecast-general-rows.jsonl | 11-110 | 100 | `3703683b669dc1d93a5cde96ebce4f52b3b7fda6ce2b8dfbc047f430fb77f6b0` | 200 | accepted (`material_check_pending`) |
| 3 | 2026-12-30 07:06:03 | forecast-general-rows.jsonl | 111-210 | 100 | `fd5233b4f36e732ce949fd978345f1f91fab9e02c8b0ffc1f79ceb4a19066760` | 200 | accepted (`material_check_pending`) |
| 4 | 2026-12-30 07:06:05 | forecast-general-rows.jsonl | 211-310 | 100 | `ad0305e23f5cd318f58490c7ea9b105c17f2f32ed374fa58f175b9247b2c1c65` | 200 | accepted (`material_check_pending`) |
| 5 | 2026-12-30 07:06:07 | forecast-general-rows.jsonl | 311-350 | 40 | `39ca0ead49d384d71bc01b6adb53b959576b427db3276f9e9cf56330ee7c5964` | 200 | accepted (`material_check_pending`) |

**Total `WEATHER_FORECAST_GENERAL` uploaded: 350 distinct rows (5 unique batches, 0 rejected, 0 duplicates).**
**Combined active total across both Intents: 1,335 distinct rows (16 unique signed batches).**

Pool status for `WEATHER_FORECAST_GENERAL` on 2026-12-30 UTC (all contributors): `{"eligible":1008,"quarantine":664,"rejected":10}`, 17 submitters (15 eligible), `corpus_version: 0d1c5727d2b8a1cfcb016308d40cd01ff12e55283cd49e5ee945dc18546d3e14`, `activation_epoch: 306`, `pending_check: 350 (oldest_seconds: 32)`.

## Superseded submission: v1 (historical only)

Submitter: `0x1f533803076313E1f7F0c3CDf7c1b14621FcfD89` (old wallet, replaced by v2 above after v1 failed the dataset gate; see [GATE.md](GATE.md)).

| # | Uploaded (UTC) | Source file | Rows | Count | Batch ID (body SHA-256) | HTTP |
|---|---|---|---|---|---|---|
| 1 | 2026-12-17 04:05:21 | rows.jsonl | 1-10 | 10 | `c18b32c181545117498f3f80a4f45defd73599159ba25a6f4c6eb85c11baff47` | 200 |
| 2 | 2026-12-17 04:05:56 | rows.jsonl | 11-302 | 292 | `c298e6804f9982658416123fecf489a885a82f3d664bd1ac5dd551c74041260c` | 200 |
| 3 | 2026-12-17 07:32:01 | batch2-rows.jsonl | 1-10 | 10 | `544f2f22c070244365778337fc297078d5f1973cc88067239daea17a9b587b60` | 200 |
| 4 | 2026-12-17 07:32:46 | batch2-rows.jsonl | 11-556 | 546 | `43e25d92159b8e61f58e60d050092d9d698a00a12f33238430c9641e0aa22fdd` | 200 |
| 5 | 2026-12-17 08:27:15 | batch3-rows.jsonl | 1-10 | 10 | `b298267ac4344d831e5ba2f425f3681c08c631920b98b488d5ff2a09cf58076b` | 200 |
| 6 | 2026-12-17 08:27:32 | batch3-rows.jsonl | 11-127 | 117 | `4a7b8b7e97229cbe9fb36635d6391e6378b632f54a775f369efd824b6532ada7` | 200 |

The rows themselves are not published here, to keep evaluation material from leaking into training data. Reviewers can regenerate them with `node build.mjs`, `node build2.mjs`, `node build3.mjs`, and `node rebalance.mjs`, or ask for the files through the private review path.
