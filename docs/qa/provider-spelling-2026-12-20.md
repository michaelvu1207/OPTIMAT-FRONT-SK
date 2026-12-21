# Provider eligibility spelling

Released d4ae0d5 on December 20, 2026. No database writes or provider imports.

Public provider reads and both chat lookup paths correct six misspellings in
the eligibility text for 2029, 4021, 3014, 2007 and 2030. The portal omits
unchanged eligibility when saving other non-fixed-route profile fields.
Explicit edits still work. Rules, prices and stored text are unchanged.

## Verification

- Replayed 31 public record excerpts in memory. Only the five expected records
  changed, with six word replacements. A second pass made no changes.
- Isolated release tree passed 170 chat/location, 16 portal and 7 operations
  tests, both type checks, frontend build and secret scan.
- Edge with mocked APIs passed provider details at 1280 and 320 px and the
  portal privacy test including both unchanged and explicitly edited text.
  The isolated server initially lacked its dependency path and mock API
  configuration. Both tests passed with those test settings supplied.

## Production verification

- Amplify master job 136 succeeded. Verified the portal save guard in the
  published bundle before updating providers and chat with revision checks.
  Both functions are active with the expected package hashes.
- All 31 public records matched the pre-release data after applying only the
  six expected word changes. Checked five detail records, four searches and
  all six corrections in the live Service Map. The map lists 30 records.

## Limits

No live writes, production model calls, screen reader or physical device tests.
Existing conversations and SQL text filters still use the original text.
Older portal sessions should refresh before editing. Older clients may
send the full profile on unrelated saves.
