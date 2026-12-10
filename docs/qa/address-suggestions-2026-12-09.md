# Address suggestions for pickup and destination

Deployed on December 9, 2026, from commit `f0736683a7d1cec60aefa80ea79e64cbf15fd57b`.

- After at least three characters and a short pause, each trip field displays up to five Amazon Location suggestions, biased toward Contra Costa County. Keyboard, click and touch can choose a candidate. Escape dismisses or cancels outstanding suggestions. Manual entry still works if Amazon Location is unavailable.
- Partial queries use a separate POST route, outside the chat submission flow. Suggestions are temporary. Only the chosen place is looked up with GetPlace in Storage mode, because its address may be included in the submitted trip. Choosing it fills that field without sending the trip or confirming a pickup or destination.
- All 155 backend tests passed with AWS calls mocked. The frontend type check, build and secret scan passed. Mocked Edge regressions passed for suggestions at 1280px and 320px, including touch emulation, keyboard navigation, stale results, cancel and reopen, manual fallback and explicit submission. Existing starter, address selection and mobile layout regressions passed. The diff was independently reviewed.
- The SAM template passed local parse and route and permission checks. CloudFormation change set validation returned no validation errors. The processed diff was limited to the geocode code, a new POST route and invocation permission, and scoped Suggest and GetPlace grants. Standalone CloudFormation lint and compliance scanners were unavailable.

Production stack reached UPDATE_COMPLETE before the frontend release. The active geocode Lambda checksum matched the tested ZIP. The previous ZIP was downloaded and checksum-verified at `/tmp/optimat-address-suggestions-release.PJP65k/rollback.zip`. Live smoke checks rejected a one-character query, suggested and resolved Walnut Creek Library through Amazon Location, and confirmed the existing geocode call still resolves Danville Community Center.

Amplify job 131 completed BUILD, DEPLOY and VERIFY at 5:01 p.m. Pacific. The public frontend bundle contains the new suggestion UI and endpoint. No production chat was created. Physical phones and VoiceOver remain unverified.
