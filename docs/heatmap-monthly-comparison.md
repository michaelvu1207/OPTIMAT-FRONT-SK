# Monthly demand and endpoint comparison

The map displays monthly average endpoint activity with transparent city labels. Both, Origins, and Destinations share one color reference for the same provider, date, status, and hour filters. The reference is the peak smoothed combined field, so switching direction does not independently stretch the palette. The diverging difference view has a separately labeled symmetric net scale: orange means more origins, blue means more destinations. Its reference is the peak smoothed absolute cell differences, an upper bound on the signed field. This makes small net differences readable without changing their values; net colors are not the endpoint intensity scale.

## Averaging

Each provider is normalized separately before summation. Coverage is the union of its active import date ranges, intersected with the selected dates. Each covered day contributes `1 / days_in_calendar_month` month equivalents. A complete month therefore contributes exactly one; partial months are prorated. Days without events inside the coverage window remain in the denominator. Status and hour filters affect events, not coverage. No time outside source coverage is assumed to be observed.

Imported coverage does not prove that every day was reported. Missing submissions cannot be distinguished from zero activity without source metadata. Combined monthly averages can represent different observation periods. The dashboard exposes each provider's dates, covered days, and month equivalents for review.

Both counts origin and destination endpoint slots, not unique trips or passengers. Origin means the departure location of each source record; destination means its arrival location. Neither implies home or activity. City labels and the comparison table include city-mapped events that may have no usable street location. Spatial intensity uses only geocoded records that pass the publication rules.

## Spatial comparison and privacy

Monthly spatial weights are calculated after independent thresholds for each provider, cell, and direction: at least 20 events and five occupied 100 m areas. Counts are rounded down to tens before dividing by month equivalents. The existing private coordinates, 1 km cells, and 1 km Gaussian smoothing remain unchanged.

A difference cell is eligible only when both directions pass for every provider with geocoded events in that cell. Suppressed and absent directions are not substituted with zero. Fully withheld cells are not exposed. Blank areas can represent insufficient data, no published coverage, or approximate balance; they are not proof of zero demand. Counts from cities and spatial cells are deliberately not presented as identical coverage.

The color scale changes with non-direction filters. Monthly normalization cannot create geographic differences when distributions are genuinely similar. Narrower time windows can reveal directional patterns, but records without relevant times are excluded from those windows.

## Verification

`scripts/operations/local_preview.mjs` runs production PostgreSQL queries against the private normalized source data. It reconciles city origin/destination counts against their respective source fields, checks mode-independent comparison inputs, and tests partial-month denominators, unequal provider reporting periods, empty selections, suppression boundaries, and missing directions with synthetic fixtures. Source data and generated reports remain outside version control.

The current local dataset has 132,281 records across four providers, with observed date bounds July 1 through December 31, 2025 for each provider. Those bounds should be rechecked whenever new imports arrive. Global origin and destination slot counts are equal by construction at full-day scope; their city and spatial distributions need not be equal.

Deployment must update the operations API before the frontend. No schema migration or source-data mutation is required for this change.

## Local validation on November 28, 2026

- Frontend check: zero errors and warnings; production build passed.
- Backend TypeScript check and all five operations API tests passed.
- All three cluster tests and the heat-surface checks passed.
- Production SQL passed source reconciliation and the synthetic coverage and suppression cases above in PGlite.
- The full dataset produced 186 published monthly cells, including 166 cells eligible for spatial differences. Mobility Matters has no street-level cells and retains city statistics.
- Concord had 3,425.8 origin endpoints/month and 3,317.3 destination endpoints/month, a net of 108.5. Full-day global endpoint slot totals are equal by construction.
- Browser checks confirmed transparent monthly labels, number visibility toggling, click-to-zoom splitting, relocated controls, and the blue/orange difference view.

These results are local verification, not a production deployment record.
