# Administrator access to service area notes

Implemented and tested locally. No database, import script or production changes.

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
- Backend type checking and all 170 chat/location, 16 portal and 7 operations
  tests passed. Mocked reads covered public provider endpoints, nested metadata,
  preserved geometry, unauthorized access, admin reads and profile updates.
- Local Edge with mocked APIs passed tests/providers/service-area-privacy.mjs
  and tests/chat/provider-details.mjs (1280 and 320 px for chat). The latter
  timed out during a concurrent build and passed on a separate rerun.

## Limits

No live account, production API, physical device or screen reader was tested
for this change. A future release must include the frontend, portal-auth,
providers, chat and other Lambda bundles serving saved responses through the
shared adapter. The live site still uses the previous behavior.
