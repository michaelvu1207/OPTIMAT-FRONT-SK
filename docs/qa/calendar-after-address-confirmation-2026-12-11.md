# Calendar after address confirmation

When the rider confirms the final trip location and the assistant tries to look up either address again in the same turn, the chat handler gives the assistant both confirmed addresses. That lookup produces no address candidates for the rider, so a travel-date question can display its calendar. A trip with an address still awaiting confirmation continues to ask the rider to confirm it.

The local browser regression followed the screenshot route from Walnut Creek Medical Center at 1425 S Main St to BART-Walnut Creek at 200 Ygnacio Valley Rd. Edge used the local frontend and actual Lambda handler with a simulated model, database, and address service. At 1280×800 and at touch viewports of 390×664 and 320×568, the test confirmed both addresses, opened the calendar inside the viewport, selected a date, and submitted it once. Picking the date alone made no chat request. The next reply presented pickup-time controls.

The existing address selection and trip schedule browser regressions passed. All 168 backend tests, both type checks, the frontend build, and the secrets scan passed. This change is local. Production behavior, physical phones, and live screen-reader speech were outside this test.
