# Chat trip schedule

Trip date questions can open a calendar popup. Time questions offer separate hour and minute dropdowns and identify the time as pickup, arrival, or return. The rider can still type an answer in chat. The card requires every displayed field and sends only when the rider activates Send answers. Selecting a date alone preserves times already provided. A known arrival time does not supply a pickup time.

- Local Edge tests covered opening the calendar, selecting a day with arrow keys, changing months, returning focus on selection or Escape, filling the time dropdowns with a keyboard, and typing a reply instead. The popup and touch submit were also checked at 320×568, 390×664, and 320×400.
- Local Safari testing with macOS VoiceOver enabled exercised opening the calendar, choosing a date, choosing the time, and submitting through a locally simulated conversation. Safari exposed date, hour, minute, and submit labels in its accessibility tree. The VoiceOver setting was restored after the test. The automation did not capture spoken output.
- Frontend check, build, and secret scan passed. All 167 backend tests and the backend type check passed. The accessibility navigation, mobile composer, language, and address selection browser regressions passed against mocked interfaces.
- Production deployment, live model behavior, and VoiceOver and TalkBack speech and gestures on physical phones remain unverified.
