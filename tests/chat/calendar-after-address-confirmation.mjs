// Exercise the local frontend and Lambda together with simulated AWS services.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { chromium } from 'playwright';

const requireInfra = createRequire(new URL('../../infra/package.json', import.meta.url));
const { tsImport } = requireInfra('tsx/esm/api');
const { Pool } = requireInfra('pg');
const { BedrockRuntimeClient } = requireInfra('@aws-sdk/client-bedrock-runtime');
const { GeoPlacesClient } = requireInfra('@aws-sdk/client-geo-places');
const { handler } = await tsImport('../../infra/lambda/chat/index.ts', import.meta.url);
const baseUrl = process.argv[2] || 'http://127.0.0.1:43111/';
const origin = new URL(baseUrl).origin;
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });

const pickup = 'Walnut Creek Medical Center, 1425 S Main St, Walnut Creek, CA 94596';
const destination = 'BART-Walnut Creek, 200 Ygnacio Valley Rd, Walnut Creek, CA 94596';
const dateQuestion = 'What date would you like to travel?';

try {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 664 }, { width: 320, height: 568 }]) {
    const touch = viewport.width < 768;
    const page = await browser.newPage({ viewport, isMobile: touch, hasTouch: touch });
    const activate = control => touch ? control.tap() : control.click();
    let trip = {};
    const sent = [];
    let lookupCount = 0;

    mock.method(Pool.prototype, 'query', async (sql, values) => {
      if (sql.startsWith('SELECT id FROM')) return { rows: [{ id: 'calendar-local' }] };
      if (sql.startsWith('SELECT trip FROM')) return { rows: [{ trip }] };
      if (sql.startsWith('INSERT INTO optimat.chat_trip_state')) trip = JSON.parse(values[1]);
      return { rows: [] };
    });
    mock.method(GeoPlacesClient.prototype, 'send', async ({ input }) => {
      lookupCount++;
      const address = input.QueryText.includes('Medical Center') ? pickup : destination;
      return { ResultItems: [{ Title: address.split(',')[0], Address: { Label: address },
        Position: [-122.05, 37.9], PlaceType: 'PointOfInterest' }] };
    });
    mock.method(BedrockRuntimeClient.prototype, 'send', async ({ input }) => {
      const text = input.messages.at(-1).content[0].text || '';
      if (text.endsWith('as my destination.')) {
        return { stopReason: 'tool_use', output: { message: { content: [{ toolUse: {
          toolUseId: 'repeat-pickup', name: 'search_addresses_from_user_query',
          input: { role: 'pickup', user_query: pickup },
        } }] } } };
      }
      const reply = text.startsWith('My travel date is ') ? 'What pickup time would you like?' : dateQuestion;
      return { stopReason: 'end_turn', output: { message: { content: [{ text: reply }] } } };
    });

    try {
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin === origin) return route.continue();
        if (url.pathname === '/health') return route.fulfill({ json: { status: 'ok' } });
        if (url.pathname === '/conversations') return route.fulfill({ json: { id: 'calendar-local', messages: [] } });
        if (url.pathname === '/chat') {
          sent.push(route.request().postDataJSON());
          const response = await handler({
            requestContext: { http: { method: 'POST' } }, rawPath: '/chat', headers: {},
            body: route.request().postData(),
          });
          return route.fulfill({ status: response.statusCode, json: JSON.parse(response.body) });
        }
        return route.fulfill({ json: [] });
      });
      await page.goto(baseUrl);
      await activate(page.getByRole('button', { name: 'Get started', exact: true }));
      await activate(page.getByRole('button', { name: 'Find accessible transportation', exact: true }));
      await page.locator('#trip-pickup').fill(pickup);
      await page.locator('#trip-destination').fill(destination);
      await activate(page.getByRole('button', { name: 'Send trip details', exact: true }));
      await activate(page.getByRole('button', { name: 'Use as pickup', exact: true }));
      await page.getByText('Please confirm your destination using the address choices above, or enter a different address.').waitFor();
      assert.equal(await page.getByRole('button', { name: 'Open calendar' }).count(), 0);
      await activate(page.getByRole('button', { name: 'Use as destination', exact: true }));
      const reply = page.getByRole('article', { name: 'OPTIMAT response' }).filter({ hasText: dateQuestion });
      const schedule = reply.getByRole('group', { name: 'Trip schedule' });
      await schedule.waitFor();
      assert.equal(await reply.locator('[data-address-choice]').count(), 0);
      assert.deepEqual(sent[0].trip_locations, { pickup, destination });
      assert.equal(sent[1].message, `Use ${pickup.split(',')[0]}, ${pickup} as my pickup.`);
      assert.equal(sent[2].message, `Use ${destination.split(',')[0]}, ${destination} as my destination.`);
      assert.equal(lookupCount, 2);

      const send = schedule.getByRole('button', { name: 'Send answers' });
      assert.equal(await send.isDisabled(), true);
      await activate(schedule.getByRole('button', { name: 'Open calendar' }));
      const popup = page.getByRole('dialog', { name: 'Travel date' });
      await popup.waitFor();
      const box = await popup.boundingBox();
      assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1 &&
        box.y + box.height <= viewport.height + 1, 'Calendar must fit within the viewport');
      const day = popup.locator('button[data-today][data-bits-day]');
      const selectedDate = await day.getAttribute('data-value');
      assert.match(selectedDate, /^\d{4}-\d{2}-\d{2}$/);
      await activate(day);
      await popup.waitFor({ state: 'hidden' });
      assert.equal(await schedule.getByLabel('Travel date', { exact: true }).inputValue(), selectedDate);
      assert.equal(sent.length, 3, 'Selecting a day does not send a message');
      await activate(send);
      await page.getByRole('group', { name: 'Pickup time', exact: true }).waitFor();
      assert.deepEqual(sent[3].trip_schedule, { date: selectedDate });
      assert.equal(trip.travel_date.iso, selectedDate);
      console.log(`PASS ${viewport.width}×${viewport.height}: confirmed screenshot route, opened and submitted the date`);
    } finally {
      await page.close();
      mock.restoreAll();
    }
  }
} finally {
  await browser.close();
}
