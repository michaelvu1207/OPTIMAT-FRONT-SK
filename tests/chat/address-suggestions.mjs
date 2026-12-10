// Local browser regression. All external requests are intercepted.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || 'http://127.0.0.1:43111/';
const library = { placeId: 'library', name: 'Walnut Creek Library', address: '1666 N Main St, Walnut Creek, CA' };
const center = { placeId: 'center', name: 'Danville Community Center', address: '420 Front St, Danville, CA' };
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
try {
  for (const width of [1280, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width === 320 });
    const queries = [];
    const trips = [];
    let releaseOld;
    let releaseSelection;
    let holdCenter = true;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(baseUrl).origin) return route.continue();
      if (url.pathname.endsWith('/health')) return route.fulfill({ json: { status: 'ok' } });
      if (url.pathname.endsWith('/conversations')) return route.fulfill({ json: { id: 'address-suggestions-test', messages: [] } });
      if (url.pathname.endsWith('/address-suggestions')) {
        const body = route.request().postDataJSON();
        queries.push(body);
        if (body.placeId) {
          if (body.placeId === 'center' && holdCenter) {
            holdCenter = false;
            await new Promise(resolve => { releaseSelection = resolve; });
          }
          const { name, address } = body.placeId === 'library' ? library : center;
          return route.fulfill({ json: { place: { name, address } } }).catch(() => {});
        }
        if (body.query === 'Wal') {
          await new Promise(resolve => { releaseOld = resolve; });
          return route.fulfill({ json: { suggestions: [center] } }).catch(() => {});
        }
        if (body.query === 'Unknown place') return route.fulfill({ status: 503, json: { error: 'Unavailable' } });
        return route.fulfill({ json: { suggestions: [body.query.startsWith('Walnut') ? library : center] } });
      }
      if (url.pathname.endsWith('/chat')) {
        trips.push(route.request().postDataJSON().trip_locations);
        return route.fulfill({ json: { message: 'Confirm your locations below.', attachments: [] } });
      }
      return route.fulfill({ json: [] });
    });

    await page.goto(baseUrl);
    await page.getByRole('button', { name: 'Get started', exact: true }).click();
    await page.getByRole('button', { name: 'Find accessible transportation', exact: true }).click();
    const form = page.getByRole('form', { name: 'Trip locations' });
    const pickup = form.getByRole('combobox', { name: /pickup/i });
    const destination = form.getByRole('combobox', { name: /destination/i });
    await pickup.fill('Wa');
    await pickup.fill('Cancel this query');
    await pickup.press('Escape');
    const oldRequest = page.waitForRequest(req => req.url().endsWith('/address-suggestions') && req.postDataJSON()?.query === 'Wal');
    await pickup.fill('Wal');
    await oldRequest;
    await pickup.fill('Walnut Creek Lib');
    const libraryOption = form.getByRole('option', { name: /Walnut Creek Library/ });
    await libraryOption.waitFor();
    assert.equal(await destination.inputValue(), '');
    assert.equal(await pickup.getAttribute('aria-expanded'), 'true');
    assert.equal(queries.some(body => body.query === 'Wa' || body.query === 'Cancel this query'), false);
    releaseOld?.();
    await pickup.press('ArrowDown');
    assert.equal(await libraryOption.getAttribute('aria-selected'), 'true');
    await pickup.press('Enter');
    const resolved = 'Walnut Creek Library, 1666 N Main St, Walnut Creek, CA';
    await page.waitForFunction(target => document.querySelector('#trip-pickup')?.value === target, resolved);
    assert.equal(await pickup.getAttribute('aria-expanded'), 'false');
    assert.equal(trips.length, 0, 'Selecting a suggestion does not submit a trip');

    await destination.fill('Danville Com');
    const centerOption = form.getByRole('option', { name: /Danville Community Center/ });
    await centerOption.waitFor();
    await destination.press('Escape');
    assert.equal(await destination.getAttribute('aria-expanded'), 'false');
    assert.equal(await destination.inputValue(), 'Danville Com');
    await destination.fill('Danville Comm');
    await centerOption.waitFor();
    if (width === 320) await centerOption.tap();
    else await centerOption.click();
    const submit = form.getByRole('button', { name: 'Send trip details' });
    await form.getByText('Filling in the selected address.', { exact: true }).waitFor();
    assert.equal(await submit.isDisabled(), true);
    await form.getByRole('button', { name: 'Cancel', exact: true }).click();
    await form.waitFor({ state: 'hidden' });
    releaseSelection?.();
    await page.getByRole('button', { name: 'Find accessible transportation', exact: true }).click();
    assert.equal(await submit.isEnabled(), true, 'Closing a pending lookup must not lock the reopened form');
    await destination.fill('Danville Co');
    await centerOption.waitFor();
    if (width === 320) await centerOption.tap();
    else await centerOption.click();
    const address = 'Danville Community Center, 420 Front St, Danville, CA';
    await page.waitForFunction(target => document.querySelector('#trip-destination')?.value === target, address);
    assert.equal(trips.length, 0);

    await destination.fill('Unknown place');
    await form.getByText('Address suggestions are unavailable. You can still enter a location.', { exact: true }).waitFor();
    await form.getByRole('button', { name: 'Send trip details' }).click();
    await page.getByText('Confirm your locations below.', { exact: true }).waitFor();
    assert.deepEqual(trips, [{ pickup: resolved, destination: 'Unknown place' }]);
    console.log(`PASS ${width}: independent suggestions, stale request, keyboard, ${width === 320 ? 'touch' : 'click'}, explicit submit and manual fallback`);
    await page.close();
  }
} finally {
  await browser.close();
}
