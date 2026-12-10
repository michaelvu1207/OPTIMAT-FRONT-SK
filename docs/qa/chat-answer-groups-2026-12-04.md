# Complete chat answers before sending

Deployed on December 4, 2026 (Pacific time) from commit `841d61953d0aa63907ff257e4a1307f6113b0285`. Production infrastructure and public frontend assets were verified.

- Find transportation opens a pickup and destination form. Both fields must contain text. The server validates both and returns address candidates. The provider search requires two confirmed addresses for the guided trip. Starting a new guided trip clears the previous trip's date and time.
- The current rider question group stages age, residence, and yes/no selections and identifies each missing answer. Selections can be changed before one submission. Refusals count as answers and leave the declined fact unknown. A declined age still prevents searches that require age information under the existing eligibility policy. Drafts stay in place after a failed request. The regular composer cannot send while a form is pending.
- The server validates the group ID, the required fields, and every answer before applying choices. Address and time clarification remain separate from the rider questions. Historical examples render the old choice attachments as read-only text.

Validation: all 145 backend tests and backend type checks passed. Frontend type check, build, and secret scan passed. Edge browser regressions for starter buttons, age, multiple yes/no choices, address selection, and time shortcuts passed at 1280px and 320px. Browser APIs were mocked, and an independent agent reviewed the diff.

Publish Lambda before the frontend so the new frontend receives structured group attachments. Live Amazon Location and Bedrock behavior, physical phones/tablets, VoiceOver, and speech remain unverified.


## Production verification

- Chat Lambda `optimat-prod-v2-chat` was updated first. AWS reported Active / Successful, and the deployed SHA-256 matched the tested ZIP. The previous package was downloaded and checksum-verified before deployment. The verified rollback ZIP and deployment metadata were saved at release time in `/tmp/optimat-answer-deploy-841d619.EF89Gg/`, a temporary directory that no longer exists on this machine.
- Amplify job 126 completed BUILD, DEPLOY and VERIFY successfully at 4:43 p.m. Pacific. The JavaScript served at the public site contained both form controls, the missing-destination message and the structured submission fields. The public API health endpoint returned OK.
- Production chat submission was not exercised. Automatic approval review denied the synthetic production test because it would create persistent chat records. No production test conversation was created by this release check.
