// Keep the UI safe even when an older API still returns internal import notes.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.argv[2] || 'http://127.0.0.1:43111/');
const provider = {
  provider_id: 2029, provider_name: 'TDT ADA Paratransit', provider_type: 'ADA Paratransit',
  eligibility_reqs: 'A professional must complete the form.',
  service_area_cities: ['Antioch', 'Pittsburg'], service_area_source: 'custom_geojson',
  service_area_notes: 'Imported from /Users/example/Downloads/private-boundary.geojson',
};
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  let saved;
  let notesRequests = 0;
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/portal-auth/providers/2029/service-area-notes')) {
      notesRequests++;
      return route.fulfill({ json: { notes: 'Admin-only source.geojson' } });
    }
    if (url.pathname.endsWith('/providers')) return route.fulfill({ json: { data: [provider] } });
    if (url.pathname.endsWith('/providers/2029')) {
      if (request.method() === 'PUT') saved = request.postDataJSON();
      return route.fulfill({ json: provider });
    }
    if (url.origin === base.origin) return route.continue();
    return route.fulfill({ json: [] });
  });
  async function checkArea() {
    await page.getByText('Cities: Antioch, Pittsburg').first().waitFor();
    assert.doesNotMatch(await page.locator('body').textContent(), /Service area notes|private-boundary/i);
  }
  await page.goto(new URL('#/providers-info', base).href);
  await page.getByRole('tab', { name: /^ADA paratransit/i }).click();
  await page.getByRole('button', { name: /TDT ADA Paratransit/ }).click();
  await checkArea();
  await page.goto(new URL('#/provider-portal/info', base).href);
  await page.evaluate(async fixture => {
    const { portalAccount } = await import('/src/lib/stores/portalAccount.ts');
    portalAccount.set({ role: 'provider' });
    const { setProvider } = await import('/src/lib/stores/providerSession.ts');
    setProvider(fixture);
  }, provider);
  await checkArea();
  await page.getByRole('button', { name: 'Edit profile', exact: true }).click();
  const save = page.getByRole('button', { name: 'Save changes', exact: true });
  await save.waitFor();
  assert.equal(await page.getByLabel('Service area notes').count(), 0);
  await save.click();
  await page.getByRole('button', { name: 'Edit profile', exact: true }).waitFor();
  assert.ok(saved && !Object.hasOwn(saved, 'service_area_notes'));
  assert.ok(!Object.hasOwn(saved, 'eligibility_reqs'), 'do not write display corrections back');
  assert.deepEqual(saved.service_area_cities, provider.service_area_cities);
  await page.getByRole('button', { name: 'Edit profile', exact: true }).click();
  await page.getByPlaceholder('Plain English eligibility and proof/application requirements from the provider row').fill('Revised requirements.');
  await save.click();
  await page.getByRole('button', { name: 'Edit profile', exact: true }).waitFor();
  assert.equal(saved.eligibility_reqs, 'Revised requirements.');
  assert.equal(notesRequests, 0);
  const switchRole = role => page.evaluate(async role => {
    const { portalAccount } = await import('/src/lib/stores/portalAccount.ts');
    portalAccount.set({ role });
  }, role);
  await switchRole('super_admin');
  const note = page.getByText('Admin-only source.geojson', { exact: true });
  await note.waitFor();
  assert.equal(notesRequests, 1);
  assert.equal(await page.locator('#service-area-notes').count(), 0);
  await switchRole('provider');
  await note.waitFor({ state: 'detached' });
  await checkArea();
  console.log('Service area privacy checks passed');
} finally {
  await browser.close();
}
