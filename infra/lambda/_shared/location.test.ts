import assert from 'node:assert/strict';
import test from 'node:test';
import { GeoPlacesClient, GetPlaceCommand, SuggestCommand } from '@aws-sdk/client-geo-places';
import { handler as locationHandler } from '../geocode/index.js';
import { normalizePlaceResults } from './location.js';

test('keeps the facility title separate from the full street address and preserves result identity', () => {
  const [place] = normalizePlaceResults([{
    Title: 'Example Medical Center',
    Address: { Label: '123 Example Street, Concord, CA 94520, USA' },
    Position: [-122.01, 37.98],
    PlaceId: 'facility-1',
    PlaceType: 'PointOfInterest',
  }], 'medical center');
  assert.equal(place.name, 'Example Medical Center');
  assert.equal(place.address, '123 Example Street, Concord, CA 94520, USA');
  assert.deepEqual([place.lat, place.lng], [37.98, -122.01]);
  assert.equal(place.placeId, 'facility-1');
  assert.equal(place.placeType, 'PointOfInterest');
});

test('does not invent a facility or street number for a road result', () => {
  const [place] = normalizePlaceResults([{
    Title: 'Kaiser Quarry Rd, Concord, CA',
    Position: [-122.01, 37.98],
    PlaceId: 'road-1',
    PlaceType: 'Street',
  }], 'Kaiser in Concord');
  assert.equal(place.name, place.address);
  assert.equal(place.placeType, 'Street');
  assert.equal(place.address, 'Kaiser Quarry Rd, Concord, CA');
});

test('drops results without usable coordinates', () => {
  assert.deepEqual(normalizePlaceResults([
    { Title: 'Missing', PlaceId: '1', PlaceType: 'PointOfInterest' },
    { Title: 'Invalid', Position: [NaN, 37], PlaceId: '2', PlaceType: 'PointOfInterest' },
  ], 'query'), []);
});


async function postSuggestion(body: unknown) {
  return await locationHandler({
    requestContext: { http: { method: 'POST' } },
    rawPath: '/address-suggestions',
    body: JSON.stringify(body),
  } as Parameters<typeof locationHandler>[0]) as { statusCode: number; body: string; headers?: Record<string, string> };
}

test('address suggestions use regional place results without returning broad roads or query refinements', async t => {
  const facility = { Title: 'Walnut Creek Library', Place: { PlaceId: 'library', PlaceType: 'PointOfInterest',
    Address: { Label: '1666 N Main St, Walnut Creek, CA' } } };
  const send = t.mock.method(GeoPlacesClient.prototype, 'send', async (command: SuggestCommand) => {
    assert.ok(command instanceof SuggestCommand);
    assert.deepEqual(command.input.BiasPosition, [-122.07, 37.91]);
    assert.equal(command.input.QueryText, 'Walnut Creek Lib');
    assert.equal(command.input.MaxResults, 5);
    assert.equal(command.input.IntendedUse, 'SingleUse');
    return { ResultItems: [
      facility, facility,
      { Title: 'Main St', Place: { PlaceId: 'road', PlaceType: 'Street', Address: { Label: 'Main St, Walnut Creek, CA' } } },
      { Title: 'More libraries', Query: { QueryId: 'query' } },
    ] };
  });
  for (const body of [{ query: '  x  ' }, { query: 'x'.repeat(201) }, { query: 'Library', placeId: 'library' }]) {
    assert.equal((await postSuggestion(body)).statusCode, 400);
  }
  assert.equal(send.mock.callCount(), 0);
  const reply = await postSuggestion({ query: ' Walnut Creek Lib ' });
  assert.equal(reply.statusCode, 200);
  assert.equal(reply.headers?.['Cache-Control'], 'no-store');
  assert.deepEqual(JSON.parse(reply.body).suggestions, [
    { placeId: 'library', name: facility.Title, address: facility.Place.Address.Label },
  ]);
});

test('resolves only the selected place for a submitted trip and handles upstream failure', async t => {
  t.mock.method(GeoPlacesClient.prototype, 'send', async (command: GetPlaceCommand) => {
    assert.ok(command instanceof GetPlaceCommand);
    assert.equal(command.input.IntendedUse, 'Storage');
    if (command.input.PlaceId === 'unavailable') throw new Error('Upstream detail should not leak');
    return { Title: 'Walnut Creek Library', Address: { Label: '1666 N Main St, Walnut Creek, CA' } };
  });
  const success = await postSuggestion({ placeId: 'library' });
  assert.equal(success.statusCode, 200);
  assert.deepEqual(JSON.parse(success.body).place, { name: 'Walnut Creek Library', address: '1666 N Main St, Walnut Creek, CA' });
  const failure = await postSuggestion({ placeId: 'unavailable' });
  assert.equal(failure.statusCode, 503);
  assert.doesNotMatch(failure.body, /Upstream detail/);
});
