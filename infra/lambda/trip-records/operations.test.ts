import { test, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { getPool } from '../_shared/db.js';
import { handler } from './index.js';
import { dashboardQuery, OPERATIONS_SQL, parseFilters } from './operations.js';

function event(query = '', auth = true, method = 'GET', route = 'operations'): APIGatewayProxyEventV2 {
  return { rawPath: `/trip-records/${route}`, rawQueryString: query,
    headers: auth ? { authorization: `Bearer ${'ab'.repeat(32)}` } : {},
    requestContext: { http: { method } } } as APIGatewayProxyEventV2;
}
afterEach(() => mock.restoreAll());

test('date, mode, pagination and hour filters reject invalid input', () => {
  for (const query of ['date_from=2025-02-30', 'date_from=2025-08-01&date_to=2025-07-01', 'mode=routes',
    'hour_from=18&hour_to=6', 'hour_from=-1', 'limit=101', 'offset=1.5', 'provider_id=NaN', 'status=P%27']) {
    assert.throws(() => parseFilters(new URLSearchParams(query)), query);
  }
  assert.equal(parseFilters(new URLSearchParams()).hourTo, 24);
  assert.equal(parseFilters(new URLSearchParams('date_to=2025-12-31')).to, '2025-12-31');
  for (const status of ['CA,UG', 'Cancelled at door', 'No-Show', 'Performed / Scheduled']) {
    assert.equal(parseFilters(new URLSearchParams({ status })).status, status);
  }
});

test('anonymous operations requests read published data, including with mock=true', async () => {
  mock.method(await getPool(), 'query', async (sql: string, args: unknown[]) => {
    assert.equal(sql, OPERATIONS_SQL);
    assert.deepEqual(args, [null, null, null, 0, 24, null, 'combined', 50, 0]);
    return { rows: [{ payload: { summary: { records: 48832 }, trips: [] } }] };
  });
  const result = await handler(event('mock=true', false)) as any;
  assert.equal(result.statusCode, 200);
  assert.equal(JSON.parse(result.body).summary.records, 48832);
});

test('login headers do not change public scope and responses are not cached', async () => {
  let observed: unknown[] = [];
  mock.method(await getPool(), 'query', async (sql: string, args: unknown[]) => {
    assert.equal(sql, OPERATIONS_SQL);
    observed = args;
    return { rows: [{ payload: { imports: [], trips: [] } }] };
  });
  const result = await handler(event('provider_id=9999&date_to=2025-12-31&mode=destinations')) as any;
  assert.equal(result.statusCode, 200);
  assert.deepEqual(observed.slice(0, 3), [9999, null, '2025-12-31']);
  assert.equal(result.headers['Cache-Control'], 'no-store');
});

test('missing migration gives an actionable response without leaking SQL or credentials', async () => {
  mock.method(await getPool(), 'query', async (sql: string) => {
    throw Object.assign(new Error('private database details'), { code: '42P01' });
  });
  const result = await handler(event()) as any;
  assert.equal(result.statusCode, 503);
  assert.match(result.body, /migration 0005/);
  assert.doesNotMatch(result.body, /private database details/);
});

test('invalid filters and unsupported writes do not query operational rows', async () => {
  mock.method(await getPool(), 'query', async () => { throw new Error('Unexpected query'); });
  assert.equal((await handler(event('hour_to=99')) as any).statusCode, 400);
  assert.equal((await handler(event('', true, 'POST')) as any).statusCode, 405);
});


test('each dashboard route and section executes only its own analysis', async () => {
  const cases = [
    { route: 'operations', section: 'map', required: 'comparison_events', absent: /pair_source|home_evidence|record_samples/, args: 9 },
    { route: 'operations', section: 'charts', required: 'selected_pairs', absent: /home_evidence|operation_spatial_cells|LIMIT \$8/, args: 7 },
    { route: 'operations', section: 'records', required: 'LIMIT $8 OFFSET $9', absent: /home_evidence|pair_source|operation_spatial_cells|record_samples/, args: 9 },
    { route: 'home-activity', section: '', required: 'home_evidence', absent: /selected_pairs|comparison_events|record_samples|LIMIT \$8/, args: 6 }
  ] as const;
  for (const item of cases) {
    const params = new URLSearchParams({ section: item.section, provider_id: '1003', offset: '50' });
    const { sql, values } = dashboardQuery(item.route, params);
    const query = mock.method(await getPool(), 'query', async (text: string, args: unknown[]) => {
      assert.equal(text, sql);
      assert.deepEqual(args, values);
      assert.equal(values[0], 1003);
      assert.equal(args.length, item.args);
      assert.ok(sql.includes(item.required));
      assert.doesNotMatch(sql, item.absent);
      return { rows: [{ payload: {} }] };
    });
    const response = await handler(event(params.toString(), false, 'GET', item.route)) as any;
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['Cache-Control'], 'no-store');
    assert.equal(query.mock.callCount(), 1);
    query.mock.restore();
  }
  assert.ok(OPERATIONS_SQL.includes('home_evidence'), 'Preserve the unsectioned response for older clients');
  assert.ok(OPERATIONS_SQL.includes('paired_analysis'));
});

test('unknown Universal sections and invalid review requests stop before the database', async () => {
  const query = mock.method(await getPool(), 'query', () => { throw new Error('Unexpected query'); });
  assert.equal((await handler(event('section=unknown')) as any).statusCode, 400);
  assert.equal((await handler(event('hour_from=24', false, 'GET', 'home-activity')) as any).statusCode, 400);
  assert.equal((await handler(event('', false, 'POST', 'home-activity')) as any).statusCode, 405);
  assert.equal(query.mock.callCount(), 0);
});
