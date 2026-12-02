# Home and activity heatmaps: local review

Baseline: `7564a6671506a9740b6ede93db6906158cfcb767`.
Branch: `codex/home-activity-heatmap-local`. No production deployment or data migration is required for this preview.

## Interpretation

The existing endpoint map remains available. The new maps classify physical endpoints as inferred home or activity locations, including return legs whose destination is home. These are inferred roles, not confirmed residential addresses. Activity means the other endpoint of a classified record, not a verified trip purpose.

The unit remains source records per month. A two-record return journey contributes two home and two activity observations. It is not collapsed into one outing, and these counts must not be described as unique riders. Different providers retain their existing booking/ride units. All raw statuses remain available; classification does not establish trip completion.

## Conservative inference

Within each source import and anonymous client, use valid two-record days with a matching return address, a matching activity address, ordered actual times, distinct home/activity address keys, and initial departure from 05:00 to 12:00. An inferred home needs at least three distinct supporting days and at least 80% of eligible evidence days. Address keys require an address and ZIP, normalized for whitespace and case.

Classify other records when exactly one endpoint matches the inferred home and the other has a different nonempty address key. This permits single-record days without requiring a matching return leg on that date. Missing identities, ambiguous evidence, missing address keys, same-address endpoints and activity-to-activity records are not forced into a role.

Evidence comes from the selected date window before status/hour filtering. Narrowing dates can remove a profile. Endpoint times still determine hourly inclusion, including home arrivals on return trips. After profile matching, records with distinct nonempty street addresses and an actual departure from 05:00 up to but excluding 12:00 use the departure as the assumed home and the arrival as the assumed activity. This fallback requires no client ID or ZIP. The review reports profile and morning-assumption counts separately. The thresholds are explicit review assumptions, not validated accuracy estimates or instructions taken from a transcript.

## Baseline coverage before the morning fallback

Private normalized source snapshot from July 1 to December 31, 2025:

| Provider | Source records | Classified records | Inferred profiles |
| --- | ---: | ---: | ---: |
| LINK Paratransit | 48,832 | 39,801 | 392 |
| WestCAT | 9,906 | 7,426 | 119 |
| Tri Delta Transit | 71,870 | 0 | 0 |
| Mobility Matters | 1,673 | 0 | 0 |
| Total | 132,281 | 47,227 | 511 |

There are 82,538 records without sufficient home evidence and 2,516 with unresolved endpoint roles. Tri Delta and Mobility Matters do not have client IDs for this inference. These records remain in the all-record endpoint view.

Before privacy suppression, 31,655 home and 33,324 activity observations have spatial cells. The combined role payload has 24 publishable cells. Reuse the existing per-provider, per-role minimum of 20 events and five occupied 100 m areas, rounded down to tens before monthly normalization. Concentrated activity addresses can be suppressed under this rule. Sparse/blank cells must not be interpreted as zero demand. City labels have broader coverage than the heat layer.

The two role maps use a shared intensity reference, synchronized pan/zoom, monthly integer labels, and an explicit classification summary. They are presented on a separate Home & Activity Review page. The original Universal Dashboard retains its endpoint map, chart panels, and original map options. Both pages have navigation links to the other page; filters are independent and reset on navigation. Classification rules and data are unchanged by this page separation.

## Verification and local startup

- Frontend `npm run check` and `npm run build`.
- Backend `npm run check` from `infra`.
- Real source reconciliation and existing monthly/privacy checks through `local_preview.mjs`.
- Synthetic home/activity tests cover reversal of return coordinates, single-record classification, missing identity, same-address ambiguity, conflicting evidence, minimum evidence days, status/hour filters, monthly normalization, privacy suppression, and response field privacy.

Use the existing private PGlite dependency and source snapshot:

```powershell
node scripts/operations/local_preview.mjs ../tmp/heatmap-preview/node_modules/@electric-sql/pglite/dist/index.js
```

In a second terminal:

```powershell
$env:VITE_OPERATIONS_PREVIEW='1'
npm run dev -- --host 127.0.0.1
```

Original page: `http://127.0.0.1:43111/#/provider-portal/universal-service-dashboard`.

Review page: `http://127.0.0.1:43111/#/provider-portal/home-activity-review`.

The private preview API binds only to `127.0.0.1:43112`. Use `--home-only` for isolated synthetic checks, or `--verify-only` for the full audit without starting the API. Raw rows, caches and generated audit JSON remain ignored and are not committed.

Rollback consists of reverting the isolated review commit, or returning to the baseline branch after preserving any later edits. No cloud database changes need reversal.
