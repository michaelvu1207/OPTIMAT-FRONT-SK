import assert from 'node:assert/strict';
import test from 'node:test';
import { GeoPlacesClient } from '@aws-sdk/client-geo-places';
import { getPool, normalizeProvider } from '../_shared/db.js';
import { correctEligibilitySpelling } from '../_shared/provider-spelling.js';
import { executeFindProviders, executeTool, type TurnContext } from './tools.js';

const cases = [
  [2029, 'must comeplete medical', 'must complete medical'],
  ['4021', 'resort transporatation option.', 'resort transportation option.'],
  [3014, 'RIchmond ID. Proof of residentcy:', 'Richmond ID. Proof of residency:'],
  [2007, 'Eligibiliity: Disabled (18+).', 'Eligibility: Disabled (18+).'],
  ['2030', 'Eligibiliity: Disabled (18+).', 'Eligibility: Disabled (18+).'],
] as const;

test('provider reads fix six known words without changing source rows or other fields', () => {
  for (const [provider_id, original, expected] of cases) {
    const row = Object.freeze({ provider_id, eligibility_reqs: original, website: original });
    const view = normalizeProvider(row);
    assert.equal(view.eligibility_reqs, expected);
    assert.equal(view.website, original);
    assert.equal(correctEligibilitySpelling(view), view);
    assert.equal(row.eligibility_reqs, original);
  }
  for (const row of [
    { provider_id: 1001, eligibility_reqs: 'comeplete' },
    { provider_id: 2029, eligibility_reqs: 'xcomeplete comepletex residentcy' },
    { provider_id: 2029, eligibility_reqs: { proof: 'comeplete' } },
    { provider_id: 2029, eligibility_reqs: null },
  ]) assert.equal(correctEligibilitySpelling(row), row);
});

test('both named lookups and trip candidates receive corrected eligibility text', async t => {
  const rows = cases.map(([provider_id, eligibility_reqs]) => ({
    provider_id, eligibility_reqs, provider_name: 'Provider ' + provider_id,
    service_zone: { type: 'Polygon', coordinates: [[[-123, 37], [-121, 37], [-121, 39], [-123, 39], [-123, 37]]] },
  }));
  t.mock.method(await getPool(), 'query', async (sql: string) => {
    assert.match(sql, /^SELECT /);
    return { rows, rowCount: rows.length };
  });
  t.mock.method(GeoPlacesClient.prototype, 'send', async () => ({ ResultItems: [{ Title: 'Concord', Position: [-122, 38] }] }));
  const turn: TurnContext = { riderEligibility: { age_range: '65_plus', residence_city: 'Concord' },
    lastSearch: null, latestAssessment: null };
  const lookup = await executeTool('get_provider_info', { provider_name: 'Provider' }, '', turn);
  assert.equal(lookup.success, true, lookup.error);
  const trip = await executeFindProviders({ source_address: '1 Main St, Concord', destination_address: '2 Main St, Concord',
    departure_time: '10:00', travel_date: '2026-12-22' }, '', turn);
  assert.equal(trip.success, true, trip.error);
  const expected = cases.map(c => c[2]);
  assert.deepEqual((lookup.data as typeof rows).map(r => r.eligibility_reqs), expected);
  assert.deepEqual(turn.lastSearch?.candidates.map(r => r.eligibility_requirement), expected);
  assert.deepEqual(rows.map(r => r.eligibility_reqs), cases.map(c => c[1]));
});
