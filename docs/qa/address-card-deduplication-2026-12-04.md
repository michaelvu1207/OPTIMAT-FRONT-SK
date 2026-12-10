# Repeated address candidate cards

Deployed on December 4, 2026 at 5:31 p.m. Pacific from commit `9823d95c380995ea98c32300a8559f90bcbc6e62`.

When the assistant repeats the same role-tagged candidate after the rider confirms the other end of the trip, the card stays with the latest reply and the earlier copy is removed. Candidates with different buildings or trip roles remain separate. Building information is included in the accessible label and confirmation message. A new guided trip can reconfirm the same address.

The Edge browser regression with mocked services passed at 1280px and 320px. It covers choosing pickup, receiving a repeat destination, seeing only one copy, confirming its building, and starting another trip with the same addresses. Existing address retries, draft preservation, separate map roles and road warnings also passed. Svelte type checking, production build and secret scan passed.

The live assistant and physical phones/tablets were not retested for this local change.

Release retest passed for address selection and starter buttons at 1280px and 320px. Amplify job 127 reported success for BUILD, DEPLOY and VERIFY. The publicly served frontend bundle contains the new candidate deduplication. No production chat was created for this release verification.
