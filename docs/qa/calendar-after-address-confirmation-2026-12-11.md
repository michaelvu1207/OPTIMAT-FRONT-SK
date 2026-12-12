# Calendar after address confirmation

When the rider confirms the final trip location and the assistant tries to look up either address again in the same turn, the chat handler gives the assistant both confirmed addresses. That lookup produces no address candidates for the rider, so a travel-date question can display its calendar. A trip with an address still awaiting confirmation continues to ask the rider to confirm it.

The local browser regression followed the screenshot route from Walnut Creek Medical Center at 1425 S Main St to BART-Walnut Creek at 200 Ygnacio Valley Rd. Edge used the local frontend and actual Lambda handler with a simulated model, database, and address service. At 1280×800 and at touch viewports of 390×664 and 320×568, the test confirmed both addresses, opened the calendar inside the viewport, selected a date, and submitted it once. Picking the date alone made no chat request. The next reply presented pickup-time controls.

The existing address selection and trip schedule browser regressions passed. All 168 backend tests, both type checks, the frontend build, and the secrets scan passed.

## Production verification

The chat Lambda was deployed from `0d4750f` and reported Active and Successful. Its code hash matched the tested package. The update used the prior RevisionId, the API health check returned HTTP 200, and the verified rollback package is retained locally in `infra/.aws-sam/calendar-confirmation-20261211.IBaIYO/`. The rider frontend was served by Amplify job 134.

The screenshot route passed on the production site through the live API at 320×568 and 390×664 in Edge touch emulation. Both runs confirmed the pickup and destination, opened the calendar inside the viewport, and selected a date. Selecting the date made no chat request. Each date was sent exactly once through Send answers, and the next live reply asked for pickup time. Physical iOS and Android devices and screen-reader speech were outside this production check.
