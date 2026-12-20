# Provider eligibility spelling

Local only. No database writes, provider imports or deployments.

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

## Limits

No live writes, production model calls, screen reader or physical device tests.
Existing conversations and SQL text filters still use the original text.
Release the portal first and refresh older sessions before releasing providers
and chat. Older clients may send the full profile on unrelated saves.
