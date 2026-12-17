# Upload batches

Intent: `WEATHER_FORECAST_VERIFY_GENERAL` · Submitter: `0x1f533803076313E1f7F0c3CDf7c1b14621FcfD89` · Network: Telegraph testnet (https://devnode.telegraphprotocol.com)

Each batch was signed by the submitter wallet (EIP-191) and uploaded as NDJSON. The batch ID is the SHA-256 of the exact uploaded body, which is what the signature covers.

| # | Uploaded (UTC) | Source file | Rows | Count | Batch ID (body SHA-256) | HTTP |
|---|---|---|---|---|---|---|
| 1 | 2026-12-17 04:05:21 | rows.jsonl | 1–10 | 10 | `c18b32c181545117498f3f80a4f45defd73599159ba25a6f4c6eb85c11baff47` | 200 |
| 2 | 2026-12-17 04:05:56 | rows.jsonl | 11–302 | 292 | `c298e6804f9982658416123fecf489a885a82f3d664bd1ac5dd551c74041260c` | 200 |
| 3 | 2026-12-17 07:32:01 | batch2-rows.jsonl | 1–10 | 10 | `544f2f22c070244365778337fc297078d5f1973cc88067239daea17a9b587b60` | 200 |
| 4 | 2026-12-17 07:32:46 | batch2-rows.jsonl | 11–556 | 546 | `43e25d92159b8e61f58e60d050092d9d698a00a12f33238430c9641e0aa22fdd` | 200 |
| 5 | 2026-12-17 08:27:15 | batch3-rows.jsonl | 1–10 | 10 | `b298267ac4344d831e5ba2f425f3681c08c631920b98b488d5ff2a09cf58076b` | 200 |
| 6 | 2026-12-17 08:27:32 | batch3-rows.jsonl | 11–127 | 117 | `4a7b8b7e97229cbe9fb36635d6391e6378b632f54a775f369efd824b6532ada7` | 200 |

**Total uploaded: 985 rows.**

Pool status for WEATHER_FORECAST_VERIFY_GENERAL on 2026-12-17: {"admitted":127,"eligible":2088,"rejected":81}, 12 submitters (all contributors, not only this one).

The rows themselves are not published here, to keep evaluation material from leaking into training data. Reviewers can regenerate them with `node build.mjs` and `node build2.mjs`, or ask for the files through the private review path.
