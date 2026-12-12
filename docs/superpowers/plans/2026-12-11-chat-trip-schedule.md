# Trip date and time controls

- [x] Attach date and time controls to the relevant trip questions and validate submitted selections.
- [x] Add a calendar popup and native time dropdowns with manual chat entry available.
- [x] Test keyboard and narrow-screen behavior locally and review the diff.
- [x] Exercise date and time submission in Safari with macOS VoiceOver enabled.
- [ ] Confirm spoken announcements and gestures on physical iOS and Android devices.

## Review (Codex reviewer, 2026-12-11)

I reviewed the code for opening focus on the active day, returning focus to the trigger on selection or dismissal from within the calendar, polite month announcements, chronological arrow navigation, and localized controls. A calendar date selection preserves previously stated times, return times persist across turns, and the search guard prompts for a pickup time if the model passes the known arrival time as departure.

The implementation agent verified keyboard operation and narrow-screen layouts with browser automation and submitted a date and time in Safari with macOS VoiceOver enabled. My review covered the code. Spoken announcements and behavior on physical phones remain unverified.
