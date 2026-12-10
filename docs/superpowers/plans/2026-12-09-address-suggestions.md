# Address suggestions in the trip form

- [x] Add a server-side Amazon Location Suggest route with a scoped IAM grant.
- [x] Add accessible address suggestions to pickup and destination while retaining manual entry and confirmation.
- [x] Verify request handling and the browser flow, and review the diff.

## Review (Codex reviewer, 2026-12-09)

Reviewed the browser component, request handlers, AWS SDK calls, permissions, and regressions. The AWS-only route sends partial text in the request body outside chat history. The selected item is resolved separately as an editable address. Trip submission and confirmation remain separate. Keyboard and touch selection, stale requests, and cancellation while opening a selected address have regression coverage. Flagged a small focus-loss status cleanup to the implementation agent. No other blockers found. Live AWS calls and real assistive technology still need verification.
