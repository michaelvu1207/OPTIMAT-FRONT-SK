# Require complete chat answers before sending

- [x] Open a two-field trip form and resolve both submitted locations as address candidates.
- [x] Stage age, residence, and yes/no answers with one submit control and a list of missing answers.
- [x] Validate answer completeness against the server's current question group before storing responses.
- [x] Verify backend and browser behavior, then record QA and review.

## Review (Codex reviewer, 2026-12-04)

Reviewed the frontend, Lambda, persisted state, and regression diff. The trip form requires both entries and waits for both address confirmations before provider search. The provider tool checks the confirmed pickup against its search argument. Starting a new guided trip clears the previous date and time. The Lambda validates the current group and all required answers before applying any choice. It fails a structured request when the group or trip state cannot be saved. The UI displays old example answers as read-only text. Address and time clarification can proceed separately from the grouped eligibility questions.

The updated frontend relies on the Lambda to return the new group attachment, so update Lambda before the frontend. Live address lookup, model follow-up, and assistive technology behavior remain outside this code review.
