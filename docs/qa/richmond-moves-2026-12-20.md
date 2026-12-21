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

Local tests passed. Production rollout and public checks pending.
