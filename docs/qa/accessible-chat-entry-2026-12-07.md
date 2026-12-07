# Accessible transportation chat entry

Implemented locally on December 7, 2026. Production deployment and live verification are pending.

- The opening buttons are Find accessible transportation and Provider information. The first opens separate pickup and destination fields, with both required before sending.
- Explicit ordinary bus, train, and bike direction requests get an immediate Google Maps handoff without trip intake. Accessibility, provider, fare, and mixed requests stay with the assistant. Other phrasings still use the assistant's route tool instructions.
- All 147 backend tests passed, along with backend and frontend type checks, the frontend build, and the secret scan. Mocked Edge regressions passed for the opening choices, address confirmation, Google Maps links, and mobile composer layout. Independent diff review completed.
- No live chat or physical device validation was performed.
