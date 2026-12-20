# Administrator access to service area notes

Deployed f0b6dd7 to production on December 20, 2026. No provider data,
database schema, import script or Lambda configuration was changed.

The Service Map and chat omit internal import notes. The Provider Portal shows
read-only notes for the selected provider only to a signed-in super administrator.
The dedicated GET route checks the session and role before querying the notes
and returns a non-cacheable response. Ordinary profile updates ignore the notes
field, including values submitted by older clients.

The shared Lambda JSON serializer omits the service_area_notes key at every
depth, including GeoJSON and historical attachments. Chat also removes it from
new search candidates and model inputs. This does not scrub arbitrary text or
change historical records.

## Validation

- Frontend checks, production build and secret scan passed.
- On the isolated release tree, backend type checking and all 168 chat/location,
  16 portal and 7 operations
  tests passed. Mocked reads covered public provider endpoints, nested metadata,
  preserved geometry, unauthorized access, admin reads and profile updates.
- Local Edge with mocked APIs passed tests/providers/service-area-privacy.mjs
  and tests/chat/provider-details.mjs (1280 and 320 px for chat). The latter
  timed out during a concurrent build and passed on a separate rerun.

## Production verification

- Amplify master job 135 succeeded. Verified active code hashes for providers,
  portal-auth, chat, messages, conversations, tool-calls, chat-examples and replay.
- The list returned 31 providers. All 31 note keys, including six local paths,
  disappeared. List, TDT ADA detail, TDT search, TDT ADA service zone and map
  payloads matched their pre-release hashes after excluding the note key.
- The anonymous notes request returned 401. On the live Service Map in Edge,
  TDT ADA showed its service area without exposing a synthetic note injected
  into the browser response to simulate stale data.

## Limits

Authenticated role checks used local mocks only. No live account, physical
mobile device or screen reader was tested for this change.
