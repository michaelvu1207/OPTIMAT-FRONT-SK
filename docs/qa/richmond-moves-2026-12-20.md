# Richmond Moves public visibility

The public provider API and chat tools exclude Richmond Moves (provider 5029)
by ID. The directory decision does not imply that the service stopped running.
The portal still reads the original record under existing permissions. No data
changes, imports, frontend changes or Lambda configuration changes.

Chat also filters explicit program mentions from provider web results and
checks English drafts before translation. Existing messages are unchanged.

## Local verification

- Verified the starting bundles against both production Lambda downloads.
- All 175 chat/location and provider tests, 17 portal tests, 7 operations tests
  and the backend TypeScript check passed in an isolated checkout.
- Tests covered both map and search paths, list, detail, service zone, trip
  filtering, named chat lookups and model retries. Synthetic records included
  a valid polygon for 5029 and an overlapping R-Transit (Richmond) service.
- No live conversation writes, administrator login, model calls or device tests.

## Release

Deployed 9ab09fb to the production providers and chat Lambdas on December 20,
2026 (Pacific). Verified revision IDs before updating, kept both rollback
packages and confirmed both active code hashes against the local zip files.

The public list went from 31 to 30. Only 5029 disappeared. The other 30
records matched their pre-release hashes. Detail 5029 returned 404, the zone
endpoint returned no geometry, and exact search was empty. Richmond search
returned only 3014 and its detail was available. The separate GeoJSON endpoint
still returned 29 features, including 3014. No live model turn was sent.
