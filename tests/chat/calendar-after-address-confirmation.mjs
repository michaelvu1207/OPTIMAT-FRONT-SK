// Exercise the local frontend and Lambda together with simulated AWS services.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
const timeQuestion = 'What pickup time would you like?';
const dateAndTime = `${dateQuestion} ${timeQuestion}`;
const manualTime = 'أود العودة الساعة ٩:٣٠ صباحًا.';
const returnQuestion = 'What time would you like to return?';
const finalReply = 'I have your return time.';
const arabicReplies = new Map([
  [dateAndTime, 'في أي تاريخ تريد السفر؟ ما وقت الانطلاق المناسب لك؟'],
  [returnQuestion, 'في أي وقت تريد العودة؟'],
  [finalReply, 'سجّلت وقت عودتك.'],
]);
const arabicCatalog = JSON.parse(readFileSync(new URL('../../infra/lambda/_shared/locales/ar.json', import.meta.url), 'utf8'));
const cases = [
  { width: 1280, height: 800 }, { width: 390, height: 664 }, { width: 320, height: 568 },
  { width: 320, height: 568, arabic: true, keyboardHeight: 348 },
  { width: 390, height: 664, arabic: true, keyboardHeight: 390 },
  { width: 664, height: 390, arabic: true },
];

function setKeyboardHeight(page, height) {
  return page.evaluate(height => {
    const viewport = window.visualViewport;
    if (height) Object.defineProperty(viewport, 'height', { configurable: true, value: height });
    else delete viewport.height;
    viewport.dispatchEvent(new Event('resize'));
  }, height);
}

try {
  for (const { width, height, arabic, keyboardHeight } of cases) {
    const touch = width < 768;
    const page = await browser.newPage({ viewport: { width, height }, isMobile: touch, hasTouch: touch,
      locale: arabic ? 'ar' : 'en-US' });
    const activate = control => touch ? control.tap() : control.click();
    const label = key => arabic ? arabicCatalog[key] : key;
    const button = (root, key) => root.getByRole('button', { name: label(key), exact: true });
    let trip = {};
    const sent = [];
    const translationErrors = [];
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
      const instruction = input.system[0].text;
      if (instruction.startsWith('Translate each string')) {
        const lines = JSON.parse(text);
        const translated = lines.map(line => {
          if (instruction.includes('into English') && line === manualTime.replace('٩:٣٠', '⟦1⟧')) {
            return 'I want to return at ⟦1⟧ AM.';
          }
          if (instruction.includes('Modern Standard Arabic') && arabicReplies.has(line)) {
            return arabicReplies.get(line);
          }
          translationErrors.push({ instruction, line });
          throw new Error('Unexpected translation');
        });
        return { stopReason: 'end_turn', output: { message: { content: [{ text: JSON.stringify(translated) }] } } };
      }
      if (text.endsWith('as my destination.')) {
        return { stopReason: 'tool_use', output: { message: { content: [{ toolUse: {
          toolUseId: 'repeat-pickup', name: 'search_addresses_from_user_query',
          input: { role: 'pickup', user_query: pickup },
        } }] } } };
      }
      let reply = text.startsWith('My travel date is ') ? timeQuestion : dateQuestion;
      if (arabic) {
        reply = dateAndTime;
        if (text.includes('My travel date is ')) reply = returnQuestion;
        if (text === 'I want to return at 9:30 AM.') reply = finalReply;
      }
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
      if (arabic) await page.locator('dialog[open] select').selectOption('ar');
      await activate(button(page, 'Get started'));
      if (arabic) {
        assert.equal(await page.locator('html').getAttribute('lang'), 'ar');
        assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
      }
      await activate(button(page, 'Find accessible transportation'));
      await page.locator('#trip-pickup').fill(pickup);
      if (arabic) assert.equal(await page.locator('#trip-pickup').evaluate(field => getComputedStyle(field).direction), 'ltr');
      await page.locator('#trip-destination').fill(destination);
      if (keyboardHeight) {
        await setKeyboardHeight(page, keyboardHeight);
        await page.waitForFunction(h => document.querySelector('.page-shell').getBoundingClientRect().height === h, keyboardHeight);
        const composer = await button(page, 'Send message').boundingBox();
        assert.ok(composer && composer.y >= 0 && composer.y + composer.height <= keyboardHeight + 1);
        await setKeyboardHeight(page);
      }
      await activate(button(page, 'Send trip details'));
      if (arabic) {
        const addresses = page.locator('[data-address-choice] bdi');
        await addresses.filter({ hasText: pickup }).waitFor();
        assert.equal(await addresses.filter({ hasText: destination }).textContent(), destination);
      }
      await activate(button(page, 'Use as pickup'));
      await page.getByText(label('Please confirm your destination using the address choices above, or enter a different address.')).waitFor();
      assert.equal(await button(page, 'Open calendar').count(), 0);
      await activate(button(page, 'Use as destination'));
      const reply = page.getByRole('article', { name: label('OPTIMAT response') })
        .filter({ hasText: arabic ? arabicReplies.get(dateAndTime) : dateQuestion });
      const schedule = reply.getByRole('group', { name: label('Trip schedule'), exact: true });
      await schedule.waitFor();
      assert.equal(await reply.locator('[data-address-choice]').count(), 0);
      assert.deepEqual(sent[0].trip_locations, { pickup, destination });
      assert.equal(sent[1].message, `Use ${pickup.split(',')[0]}, ${pickup} as my pickup.`);
      assert.equal(sent[2].message, `Use ${destination.split(',')[0]}, ${destination} as my destination.`);
      assert.equal(lookupCount, 2);

      const send = button(schedule, 'Send answers');
      const open = button(schedule, 'Open calendar');
      assert.equal(await send.isDisabled(), true);
      if (keyboardHeight) {
        await open.focus();
        await page.keyboard.press('Enter');
      } else await activate(open);
      const popup = page.getByRole('dialog', { name: label('Travel date'), exact: true });
      await popup.waitFor();
      const box = await popup.boundingBox();
      assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 1 &&
        box.y + box.height <= height + 1, 'Calendar must fit within the viewport');
      const dateControl = schedule.getByLabel(label('Travel date'), { exact: true });
      let selectedDate;
      if (arabic) {
        const heading = popup.locator('[aria-live="polite"]');
        const month = await heading.textContent();
        assert.match(month, /\p{Script=Arabic}/u);
        await activate(button(popup, 'Next month'));
        assert.notEqual(await heading.textContent(), month);
        await activate(button(popup, 'Previous month'));
        assert.equal(await heading.textContent(), month);
        if (keyboardHeight) {
          await page.keyboard.press('Escape');
          await popup.waitFor({ state: 'hidden' });
          await page.waitForFunction(el => document.activeElement === el, await open.elementHandle());
          await page.keyboard.press('Enter');
          await popup.waitFor();
        }
      }
      if (keyboardHeight) {
        const focused = popup.locator('[data-bits-day]:focus');
        await focused.waitFor();
        assert.match(await focused.getAttribute('aria-label'), /\p{Script=Arabic}/u);
        const initialDay = await focused.getAttribute('data-value');
        await page.keyboard.press('ArrowRight');
        selectedDate = await focused.getAttribute('data-value');
        const nextDay = new Date(initialDay + 'T00:00:00Z');
        nextDay.setUTCDate(nextDay.getUTCDate() + 1);
        assert.equal(selectedDate, nextDay.toISOString().slice(0, 10));
        await page.keyboard.press('Enter');
      } else {
        const day = popup.locator('button[data-today][data-bits-day]');
        selectedDate = await day.getAttribute('data-value');
        await activate(day);
      }
      assert.match(selectedDate, /^\d{4}-\d{2}-\d{2}$/);
      await popup.waitFor({ state: 'hidden' });
      assert.equal(await dateControl.inputValue(), selectedDate);
      assert.equal(sent.length, 3, 'Selecting a day does not send a message');
      let selection = { date: selectedDate };
      if (arabic) {
        const hour = schedule.getByRole('combobox', { name: label('Hour'), exact: true });
        const minute = schedule.getByRole('combobox', { name: label('Minutes'), exact: true });
        assert.ok((await schedule.ariaSnapshot()).includes(`group "${label('Pickup time')}"`));
        await schedule.locator('[aria-live="polite"]').filter({ hasText: /\p{Script=Arabic}/u }).waitFor();
        assert.equal(await send.isDisabled(), true);
        if (keyboardHeight) {
          await page.waitForFunction(el => document.activeElement === el, await open.elementHandle());
          await page.keyboard.press('Tab');
          assert.equal(await dateControl.evaluate(el => document.activeElement === el), true);
          await hour.focus();
          await page.keyboard.press('ArrowDown');
        } else await hour.selectOption('09');
        assert.ok(await hour.inputValue());
        assert.equal(await send.isDisabled(), true);
        if (keyboardHeight) {
          await page.keyboard.press('Tab');
          assert.equal(await minute.evaluate(el => document.activeElement === el), true);
          await page.keyboard.press('ArrowDown');
        } else await minute.selectOption('30');
        assert.ok(await minute.inputValue());
        assert.equal(sent.length, 3, 'Selecting time does not send a message');
        selection = { date: selectedDate, time: `${await hour.inputValue()}:${await minute.inputValue()}`, time_kind: 'pickup' };
        if (keyboardHeight) {
          await page.keyboard.press('Tab');
          assert.equal(await send.evaluate(el => document.activeElement === el), true);
          await page.keyboard.press('Enter');
        } else await activate(send);
        await page.getByRole('group', { name: label('Return time'), exact: true }).waitFor();
      } else {
        await activate(send);
        await page.getByRole('group', { name: label('Pickup time'), exact: true }).waitFor();
      }
      assert.deepEqual(sent[3].trip_schedule, selection);
      assert.equal(trip.travel_date.iso, selectedDate);
      if (arabic) {
        assert.equal(sent[3].language, 'ar');
        const manual = page.getByRole('textbox', { name: label('Your question'), exact: true });
        await manual.fill(manualTime);
        await manual.press('Enter');
        await page.getByText(arabicReplies.get(finalReply), { exact: true }).waitFor();
        assert.equal(sent[4].message, manualTime);
        assert.equal(sent[4].trip_schedule, undefined);
        await page.locator('[role="status"][aria-live="polite"]')
          .filter({ hasText: label('New response available in the conversation.') }).waitFor({ state: 'attached' });
        assert.deepEqual(translationErrors, []);
      }
      console.log(`PASS ${arabic ? 'ar' : 'en'} ${width}×${height}: confirmed screenshot route, ${arabic ? 'date and time, Arabic manual time and accessibility checks' : 'opened and submitted the date'}`);
    } finally {
      await page.close();
      mock.restoreAll();
    }
  }
} finally {
  await browser.close();
}
