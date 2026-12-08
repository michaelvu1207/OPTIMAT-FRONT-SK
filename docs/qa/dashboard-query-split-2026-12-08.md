# Dashboard query split — December 8, 2026

Production Lambda deployed December 8, 2026 at 12:02 p.m. Pacific. The frontend publishes through the Amplify build of this release on master.

## Loading behavior

- Universal Dashboard requests the map, summary, filter options and first records page from `GET /trip-records/operations?section=map`. Its charts load independently after that response. Pagination requests `section=records` and keeps the map mounted.
- Home & Activity Review calls `GET /trip-records/home-activity` for the role maps, classification coverage and filter options. The two pages share the published import allowlist, date and time rules, and spatial privacy thresholds.
- The unsectioned operations API retains the full response for existing clients. Both new pages select the smaller queries explicitly. Deploy the backend before the updated frontend.
- Monthly counts are grouped by provider before weighting. Both map layers reuse one spatial join. A difference cell requires two publishable directions for every contributing provider, including providers with entirely suppressed counts.

## Validation

The local PGlite benchmark used 132,281 records from the four reviewed imports and 211,885 simulated spatial assignments. Source records and assignments stayed on the machine. The comparison used the original SQL from `5041e8d`, the same inputs, and equal query parameters. SQL durations exclude network transfer and browser rendering.

| New query, default selection | Local median, three runs |
|---|---:|
| Universal map, summary and first page | 2.31 s |
| Home & Activity Review | 1.89 s |
| Universal charts, requested after first screen | 1.76 s |
| Next 50 records | 0.15 s |
| Full response for legacy clients | 4.93 s |

The original combined SQL took 76.43 s in a separate run on the same local fixture. With WestCAT, Performed, August 2025, 08:00–18:00, destinations and offset 50, 1,310 records matched. The second page contained 50 records. All corresponding payloads matched the baseline, including classifications and rounding.

The production query took 10.13 s during the December 8 investigation. Production grid distribution, Aurora resources and browser rendering differ from the local benchmark.

The unfiltered and filtered results were checked against the original SQL, including classification, published cells, charts and record ordering. Synthetic tests covered privacy suppression, monthly coverage, direction switches, empty results and missing times. The Edge regression used mocked APIs to verify first-screen rendering while charts were pending, stable pagination, delayed chart responses, invalid filters, mismatched import IDs, and independent review maps.

Frontend checks, build and secret scan passed. Backend TypeScript, 147 chat/location tests and seven operations tests passed. The heat-surface and demand-scale tests passed. Browser validation used desktop Edge. Real-phone checks are pending.


## Production API verification

The deployed Lambda entry point matched the committed baseline before the update. The rollback ZIP was downloaded and hash-verified. The update used the current revision ID. Lambda reported Active and Successful with the release package SHA-256 `B4O/y0PoXu1e0KYYFmwBgzwk+GZ1MkQjyrtcO/KaMFo=`.

| Production GET, one sample per case | Before | After |
|---|---:|---:|
| Universal first screen | 13.87 s (combined response) | 3.12 s |
| Charts after the first screen | Included in combined response | 2.24 s |
| Home & Activity | Used the same combined response | 2.35 s |
| Second page, 50 records | 10.17 s | 0.27 s |
| Unsectioned API for existing clients | 13.87 s | 5.75 s |

These are end-to-end HTTP durations from one client. Before and after the update, the check compared each response field on the real production grids for the default selection (132,281 records) and the filtered WestCAT case (1,310 records). Both the assembled split responses and the legacy response matched the original, including ordered trip pages and the default second page. The comparison normalized ordering of tied city/direction chart rows. The backend release archive retains the rollback ZIP, hashes, timings and the post-publish desktop browser verification output.
