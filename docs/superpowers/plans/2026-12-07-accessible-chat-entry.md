# Accessible transportation chat entry

- [x] Rename the trip entry and remove the ordinary directions entry.
- [x] Route explicit bus and bike direction requests straight to Google Maps without trip intake.
- [x] Test both layers and review the diff before publishing.

## Review (Codex reviewer, 2026-12-07)

Reviewed the frontend, Lambda and regression changes. The opening shows two actions, and the renamed accessible transportation action still opens the pickup and destination form. Clear bus, rail and bike direction requests can return a Google Maps link before trip intake. The direct rule was narrowed to explicit direction requests after review, and regression coverage keeps accessibility, fares, bike policies and mixed requests in the normal assistant flow. Less explicit wording still relies on the assistant instructions. No further blocking findings in the final diff.
