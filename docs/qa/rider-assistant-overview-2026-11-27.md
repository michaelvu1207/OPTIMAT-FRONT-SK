# Rider assistant overview diagram

## Changes

- Added the supplied English product overview PNG to the static assets without altering it.
- Added a responsive diagram section after the introductory Overview and before "Who is OPTIMAT for?" on the What is OPTIMAT page.
- Added an English text equivalent, descriptive alternative text, and a keyboard-accessible full-size image link that announces its new tab.
- Clarified that matches and eligibility are preliminary, providers make the final eligibility decision, and OPTIMAT does not book rides or confirm reservations.

## Validation

- `npm run check`: passed with zero errors and zero warnings.
- `npm run build`: passed. Existing warnings concern the placement of the SSR option, Leaflet imports, and chunk size.
- `npm run security:secrets`: passed.
- Local Edge browser checks at desktop (1440 x 1100) and mobile (390 x 844) viewport sizes: image loaded at its original 1742 x 1018 dimensions, scaled proportionally, and did not cause horizontal overflow. The full-size link opened the original PNG in a new tab.
- Captured desktop and mobile screenshots for visual inspection.

## Not verified

- Real phones or tablets, VoiceOver, and other screen readers were not tested.
- No live-site verification was performed.

## Deployment

Implemented locally only. Not pushed or deployed.
