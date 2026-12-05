# Complete chat answers before sending

Implemented locally on December 4, 2026. Deployment and production verification are pending.

- Find transportation opens a pickup and destination form. Both fields must contain text. The server validates both and returns address candidates. The provider search requires two confirmed addresses for the guided trip. Starting a new guided trip clears the previous trip's date and time.
- The current rider question group stages age, residence, and yes/no selections and identifies each missing answer. Selections can be changed before one submission. Refusals count as answers and leave the declined fact unknown. A declined age still prevents searches that require age information under the existing eligibility policy. Drafts stay in place after a failed request. The regular composer cannot send while a form is pending.
- The server validates the group ID, the required fields, and every answer before applying choices. Address and time clarification remain separate from the rider questions. Historical examples render the old choice attachments as read-only text.

Validation: all 145 backend tests and backend type checks passed. Frontend type check, build, and secret scan passed. Edge browser regressions for starter buttons, age, multiple yes/no choices, address selection, and time shortcuts passed at 1280px and 320px. Browser APIs were mocked, and an independent agent reviewed the diff.

Publish Lambda before the frontend so the new frontend receives structured group attachments. Live Amazon Location and Bedrock behavior, physical phones/tablets, VoiceOver, and speech remain unverified.
