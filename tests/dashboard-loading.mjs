import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.argv[2] || 'http://127.0.0.1:43111/';
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const imports = [{ id: 'published', provider_id: 2006, provider_name: 'Example agency', row_count: 51 }];
const options = { imports, statuses: ['P'] };
const trip = n => ({ id: String(n), source_row: n, provider_name: 'Example agency', status: 'P' });
const spatial = { cells: [], geocoded_events: 0, total_events: 102 };
const monthly = { coverage: [], cells: [], cities: [], origins: 0, destinations: 0, origin_geocoded: 0, destination_geocoded: 0 };
const map = { ...options, heat_points: [], summary: { records: 51, riders: 1 },
  event_summary: { mapped: 0, unmapped: 102, missing_time: 0 }, spatial_analysis: spatial,
  trips: Array.from({ length: 50 }, (_, i) => trip(i + 1)) };
const home = { ...monthly, quality: { classified: 1, records: 1, profile_classified: 1, no_home_evidence: 0, unresolved_endpoints: 0 } };
const requests = [];
let chartsGate = Promise.withResolvers();
const pairs = { selected_pairs: 0, changed_activity_pairs: 0, points: [], events: { mapped: 0, unmapped: 0 },
  quality: { excluded_records: 51, source_records: 51, valid_pairs: 0, single_trip_days: 0, multi_trip_days: 0,
    missing_time_pairs: 0, invalid_sequence_pairs: 0, unmatched_home_pairs: 0, missing_client_records: 0 } };
let mismatchedImport = false;
try {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(base).origin) return route.continue();
    if (url.pathname.endsWith('/home-activity')) {
      requests.push('home');
      return route.fulfill({ json: { ...options, home_activity: home } });
    }
    if (url.pathname.endsWith('/operations')) {
      const section = url.searchParams.get('section');
      requests.push(section);
      if (section === 'map') return route.fulfill({ json: map });
      if (section === 'charts') {
        await chartsGate.promise;
        return route.fulfill({ json: { import_ids: ['published'], paired_analysis: pairs,
          record_analysis: { records: 0, daily: [], cities: [], statuses: [] } } });
      }
      if (section === 'records') return route.fulfill({ json: {
        import_ids: [mismatchedImport ? 'new-import' : 'published'], trips: [trip(51)] } });
      throw new Error('Unexpected operations section');
    }
    return route.fulfill({ json: [] });
  });
  await page.goto(base + '#/provider-portal/universal-service-dashboard');
  await page.getByText('Loading trip charts…').waitFor();
  const canvas = page.locator('.heat-map canvas');
  const firstCanvas = await canvas.elementHandle();
  assert.ok(firstCanvas);
  // Invalid draft filters must leave the last applied query and pending charts usable.
  await page.getByLabel('Start date').fill('2026-12-08');
  await page.getByLabel('End date').fill('2026-12-01');
  await page.getByRole('alert').filter({ hasText: 'Start date must' }).waitFor();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByText(/Source row 51 /).waitFor();
  assert.ok(await firstCanvas.evaluate(el => el.isConnected), 'Pagination must keep the map mounted');
  chartsGate.resolve();
  await page.getByRole('heading', { name: 'Service activity' }).waitFor();
  assert.ok(await page.getByText(/Source row 51 /).isVisible(), 'Late charts must preserve the current page');
  await page.getByLabel('Map locations').selectOption('paired');
  chartsGate = Promise.withResolvers();
  await page.getByLabel('End date').fill('2026-12-08');
  await page.getByText('Loading paired trips…').waitFor();
  chartsGate.resolve();
  await page.getByText('No mapped events', { exact: true }).waitFor();
  await page.getByRole('alert').waitFor({ state: 'hidden' });
  await page.getByText(/Source row 1 /).waitFor();
  mismatchedImport = true;
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'published data changed' }).waitFor();
  assert.ok(await page.getByText(/Source row 1 /).isVisible());
  await page.getByRole('link', { name: 'Compare home and activity review' }).click();
  await page.getByRole('heading', { name: /Home and activity locations/ }).waitFor();
  assert.equal(await canvas.count(), 2);
  assert.deepEqual(requests, ['map', 'charts', 'records', 'map', 'charts', 'records', 'home']);
  assert.deepEqual(errors, []);
  console.log('Dashboard routing, first paint, paging, import consistency and review maps passed.');
} finally {
  chartsGate.resolve();
  await browser.close();
}
