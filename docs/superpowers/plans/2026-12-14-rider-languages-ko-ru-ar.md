# Korean, Russian, and Arabic rider languages

- [x] Add Korean, Russian, and Arabic to the rider language menu and shared translation catalogs.
- [x] Use the existing two-way chat translation and keep structured trip details independent of translation.
- [x] Reuse right-to-left direction for Arabic and isolate English addresses inside Arabic layouts.
- [x] Exercise the Walnut Creek Medical Center to BART-Walnut Creek route in Arabic at narrow portrait and landscape sizes.
- [x] Record local verification and screen-reader coverage, then review the diff.

## Review (Codex reviewer, 2026-12-14)

All three new catalogs cover the 249 existing strings and preserve interpolation placeholders. The existing translation boundary continues to protect structured trip data. The calendar keeps chronological left-to-right day navigation inside the Arabic interface so horizontal arrow keys follow the visual order. The focused language tests passed.

I flagged two rider interface gaps for follow-up in this change. The navigation dropdown needs a logical start anchor to stay inside the viewport in Arabic. Provider details needs localized region names and left-to-right isolation for phone numbers. This was a code and unit-test review. Physical device screen-reader speech is outside its coverage.
