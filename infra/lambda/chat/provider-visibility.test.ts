import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { GeoPlacesClient } from '@aws-sdk/client-geo-places';
import { getPool } from '../_shared/db.js';
import { handler } from '../providers/index.js';
import { executeTool, type TurnContext } from './tools.js';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { handler as chat } from './index.js';
import { checkProviderClaims } from './provider-claims.js';

const zone = { type: 'Polygon', coordinates: [[[-123, 37], [-121, 37], [-121, 39], [-123, 39], [-123, 37]]] };
const rows = [
  { provider_id: 5029, provider_name: 'Richmond Moves', is_operating: true, service_zone: zone },
  { provider_id: '3014', provider_name: 'R-Transit (Richmond)', is_operating: null, service_zone: zone },
  { provider_id: '9999', provider_name: 'Inactive', is_operating: false, service_zone: zone },
];
const trip = { source_address: '1 Main St, Richmond', destination_address: '2 Main St, Richmond' };
const turn: TurnContext = { riderEligibility: { age_range: '65_plus', residence_city: 'Richmond' },
  lastSearch: null, latestAssessment: null };

async function mockReads(t: TestContext, fallback = false) {
  t.mock.method(await getPool(), 'query', async (sql: string, params: unknown[]) => {
    assert.match(sql, /^SELECT /);
    if (fallback && /get_providers_geojson|search_providers/.test(sql)) throw Object.assign(new Error('no RPC'), { code: '42883' });
    if (sql.includes('get_providers_geojson')) return { rows: [{ geojson: {
      features: rows.map(p => ({ properties: { ...p, provider_id: String(p.provider_id) } })),
    } }] };
    if (sql.includes('WHERE service_zone IS NOT NULL')) return { rows: rows.map(p => ({
      ...p, service_zone: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: zone }] },
    })) };
    if (sql.includes('WHERE provider_id =')) return { rows: rows.filter(p => String(p.provider_id) === String(params[0])) };
    if (params?.[0] === '%Richmond Moves%') return { rows: [rows[0]] };
    return { rows };
  });
  t.mock.method(GeoPlacesClient.prototype, 'send', async () => ({ ResultItems: [{ Title: 'Richmond', Position: [-122, 38] }] }));
}

async function request(path: string, status = 200) {
  const [rawPath, rawQueryString] = path.split('?');
  const post = path.endsWith('/filter');
  const result = await handler({ rawPath, rawQueryString, headers: {}, requestContext: { http: { method: post ? 'POST' : 'GET' } },
    body: post ? JSON.stringify(trip) : undefined } as any) as { statusCode: number; body: string };
  assert.equal(result.statusCode, status, path);
  return JSON.parse(result.body);
}

for (const fallback of [false, true]) {
  test('public provider reads exclude 5029 and retain R-Transit, RPC fallback ' + fallback, async t => {
    await mockReads(t, fallback);
    for (const path of ['/providers', '/providers/search?q=Richmond', '/providers/map', '/providers/filter']) {
      const result = await request(path);
      const data = result.features || result.data || result;
      assert.deepEqual(data.map((p: any) => String((p.properties || p).provider_id)), ['3014'], path);
    }
    await request('/providers/5029', 404);
    assert.equal((await request('/providers/3014')).provider_name, 'R-Transit (Richmond)');
    assert.equal((await request('/providers/5029/service-zone')).raw_data, null);
  });
}

test('chat excludes 5029 by exact name, partial search and trip even with an active zone', async t => {
  await mockReads(t);
  const exact = await executeTool('get_provider_info', { provider_name: 'Richmond Moves' }, '', turn);
  assert.equal(exact.success, false);
  const partial = await executeTool('get_provider_info', { provider_name: 'Richmond' }, '', turn);
  assert.equal(partial.providerId, 3014);
  const found = await executeTool('find_providers', { ...trip, departure_time: '10:00', travel_date: '2026-12-22' }, '', turn);
  assert.equal(found.success, true, found.error);
  assert.deepEqual(turn.lastSearch?.candidates.map(p => p.provider_name), ['R-Transit (Richmond)']);
});

test('web answers and model drafts cannot reintroduce the excluded service', async t => {
  const oldKey = process.env.TAVILY_API_KEY;
  process.env.TAVILY_API_KEY = 'mock';
  t.after(() => { if (oldKey === undefined) delete process.env.TAVILY_API_KEY; else process.env.TAVILY_API_KEY = oldKey; });
  t.mock.method(globalThis, 'fetch', async () => Response.json({ answer: 'Try Richmond Moves.',
    results: [{ url: 'https://example.org/richmond-moves' }, { title: 'R-Transit (Richmond)' }] }));
  const search = (question: string) => executeTool('general_provider_question', { question }, '',
    { ...turn, locationMessages: ['Search the web for Richmond rides'] });
  assert.equal((await search('Richmond Moves')).success, false);
  const result = await search('Richmond rides');
  assert.match(JSON.stringify(result.data), /R-Transit/);
  assert.doesNotMatch(JSON.stringify(result.data), /richmond[ -]moves/i);
  const issue = checkProviderClaims('Which rides?', 'Try Richmond Moves.', []);
  assert.ok(issue);
  assert.doesNotMatch(issue.fallback, /Richmond Moves/);
  assert.equal(checkProviderClaims('Which rides?', 'Try R-Transit (Richmond).', []), null);
});

test('a repeated model recommendation is replaced before delivery', async t => {
  t.mock.method(await getPool(), 'query', async (sql: string) => ({
    rows: sql.startsWith('SELECT id FROM') ? [{ id: 'local-test' }] : [],
  }));
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', async () => {
    calls++;
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'Try Richmond Moves.' }] } } };
  });
  const result = await chat({ rawPath: '/chat', headers: {}, requestContext: { http: { method: 'POST' } },
    body: JSON.stringify({ conversation_id: 'local-test', message: 'What rides are in Richmond?' }) } as any) as { statusCode: number; body: string };
  assert.equal(result.statusCode, 200);
  assert.equal(calls, 2);
  assert.doesNotMatch(result.body, /Richmond Moves/i);
  assert.match(JSON.parse(result.body).message, /other transportation options/);
});
