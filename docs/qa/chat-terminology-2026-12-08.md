# Chat terminology guide

Chat uses the 45 concepts in the final OPTIMAT Word guide for rider-facing answers. Explicit questions about a term or a comparison get a short definition without a web search or trip intake. Other questions retain conversation context, provider lookup and the existing preliminary eligibility assessment. The guide supplies wording. Provider records establish which services a program offers.

The chat cards explain curb-to-curb, door-to-door and door-through-door assistance. The One Seat Ride display name keeps the existing provider identity for matching. The details card labels the price “Cost for the ride.”

All 153 backend tests passed, including the guide entries, aliases, comparisons, conversation persistence and provider-specific questions. The frontend and backend type checks, production build, terminology check and secret scan passed. Mocked Edge tests exercised details and referral cards at widths of 320 and 1280 pixels. The composer regression passed at 13 viewport sizes. The bundled Lambda handler loaded and validated a request locally.

The release from `04f22cf` was deployed on December 8, 2026. Amplify job 130 completed BUILD, DEPLOY and VERIFY successfully. The public bundle served the updated wording. Edge loaded the production site and rendered both types of cards with mocked chat data at 320 and 1280 pixels.

The production chat Lambda reported Active / Successful. Its deployed SHA-256 matched the tested package (`XatvIS33LtjQh+lcfaaawf3yb/irAk58Ecuufr0w2lE=`). The prior ZIP was saved and checksum-verified, and the update used its RevisionId. The rollback package is retained locally under `infra/.aws-sam/chat-terminology-20261208.ad7NpN/rollback.zip`. The public API health response was OK. A request with an unknown conversation ID reached the database-backed chat lookup and returned the expected 404. No production conversation was created. Full glossary conversations were exercised locally. Physical devices and screen readers were not tested.
