# Repeated address candidates

- [x] Keep one card for a repeated candidate across messages, using the newest response.
- [x] Preserve separate cards for different buildings and trip roles, plus selection state for repeated cards.
- [x] Verify the guided-trip duplicate and existing address flows, then record the review and QA.

## Review (Codex reviewer, 2026-12-04)

Reviewed the address rendering, selection state, and regression diff. Repeated scoped candidates move to the newest reply, with selected state keyed to the candidate and an entry form available on the reply that still has the address choices. The planned browser regression covers the repeated destination while preserving the pickup and a separate building at the same street address.

The review found that same-name buildings at one address need their building detail included in the confirmation message and accessible card label. Otherwise the displayed choices are distinct but send the same address confirmation. Older unscoped results can offer both actions, so an unscoped result and a later explicitly scoped result use different candidate keys. The production case under review had an explicit destination role in both replies.

Final review confirmed that the confirmation message and accessible label include the chosen building, and a successfully submitted new trip clears old address selections so the same address can be confirmed again.
