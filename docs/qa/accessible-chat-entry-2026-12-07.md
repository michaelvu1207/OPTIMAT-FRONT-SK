# Accessible transportation chat entry

Deployed on December 7, 2026, from commit `5041e8dbc4d79a427b247c87fa78c57150a1edca`.

- The opening buttons are Find accessible transportation and Provider information. The first opens separate pickup and destination fields, with both required before sending.
- Explicit ordinary bus, train, and bike direction requests get an immediate Google Maps handoff without trip intake. Accessibility, provider, fare, and mixed requests stay with the assistant. Other phrasings still use the assistant's route tool instructions.
- All 147 backend tests passed, along with backend and frontend type checks, the frontend build, and the secret scan. Mocked Edge regressions passed for the opening choices, address confirmation, Google Maps links, and mobile composer layout. Independent diff review completed.
- No live chat or physical device validation was performed.

The production chat Lambda reported Active / Successful at 12:58 a.m. Pacific and its code checksum matched the tested package. Its prior package was downloaded and checksum-verified before the update. The verified rollback package and metadata were saved at release time in `/tmp/optimat-accessible-entry.2Z5LMq/`, a temporary directory that no longer exists on this machine. The public API health endpoint returned OK.

Amplify job 128 completed BUILD, DEPLOY and VERIFY at 1:00 a.m. Pacific. The public JavaScript bundle has the renamed opening button and the two-field form, and no Public transit or biking starter. Google Maps handoff behavior was checked locally and no production test conversation was sent.
