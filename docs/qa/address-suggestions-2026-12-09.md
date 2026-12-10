# Address suggestions for pickup and destination

Implemented locally on December 9, 2026. No production deployment.

- After at least three characters and a short pause, each trip field displays up to five Amazon Location suggestions, biased toward Contra Costa County. Keyboard, click and touch can choose a candidate. Escape dismisses or cancels outstanding suggestions. Manual entry still works if Amazon Location is unavailable.
- Partial queries use a separate POST route, outside the chat submission flow. Suggestions are temporary. Only the chosen place is looked up with GetPlace in Storage mode, because its address may be included in the submitted trip. Choosing it fills that field without sending the trip or confirming a pickup or destination.
- All 155 backend tests passed with AWS calls mocked. The frontend type check, build and secret scan passed. Mocked Edge regressions passed for suggestions at 1280px and 320px, including touch emulation, keyboard navigation, stale results, cancel and reopen, manual fallback and explicit submission. Existing starter, address selection and mobile layout regressions passed. The diff was independently reviewed.
- The SAM template parsed locally and the POST route and Places permission were checked. CloudFormation schema/compliance tools and live AWS permission checks were not run. Real Amazon Location responses, production chat, physical phones and VoiceOver remain unverified.
- For deployment, verify the production SAM changeset and publish the route, Places grant and geocoding Lambda before releasing the frontend.
