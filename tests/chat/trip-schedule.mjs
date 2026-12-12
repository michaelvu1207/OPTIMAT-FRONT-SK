// Local-only. External chat, map and provider requests are mocked.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || 'http://127.0.0.1:43111/';
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });

async function openTrip(viewport) {
  const phone = viewport.width < 768;
  const page = await browser.newPage({ viewport, isMobile: phone, hasTouch: phone, locale: 'en-US' });
  const requests = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseUrl).origin) return route.continue();
    if (url.pathname.endsWith('/health')) return route.fulfill({ json: { status: 'ok' } });
    if (url.pathname.endsWith('/conversations')) return route.fulfill({ json: { id: 'schedule-local', messages: [] } });
    if (url.pathname.endsWith('/chat')) {
      requests.push(route.request().postDataJSON());
      const response = [
        { message: 'What date would you like to travel? What pickup time would you like?', attachments: [
          { type: 'trip_schedule', data: { date: true, time: 'pickup' } },
        ] },
        { message: 'What time would you like to return?', attachments: [
          { type: 'trip_schedule', data: { date: false, time: 'return' } },
        ] },
        { message: 'Thanks, I have your schedule.', attachments: [] },
      ][requests.length - 1];
      return route.fulfill({ json: response });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto(baseUrl);
  await page.getByRole('button', { name: 'Get started', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Your question', exact: true });
  await input.fill('I need a ride from Walnut Creek to Concord.');
  await input.press('Enter');
  const card = page.getByRole('group', { name: 'Trip schedule', exact: true });
  await card.waitFor();
  return { page, requests, input, card };
}

try {
  for (const viewport of [
    { width: 1280, height: 800 }, { width: 320, height: 568 }, { width: 390, height: 664 }, { width: 320, height: 400 },
  ]) {
    const { page, requests, input, card } = await openTrip(viewport);
    const date = card.getByLabel('Travel date', { exact: true });
    const hour = card.getByRole('combobox', { name: 'Hour', exact: true });
    const minute = card.getByRole('combobox', { name: 'Minutes', exact: true });
    const send = card.getByRole('button', { name: 'Send answers' });
    const calendarButton = card.getByRole('button', { name: 'Open calendar' });
    const calendar = page.getByRole('dialog', { name: 'Travel date', exact: true });
    assert.equal(await send.isDisabled(), true);
    assert.equal(await input.isEnabled(), true);
    assert.match(await card.ariaSnapshot(), /group "Trip schedule"[\s\S]+Travel date[\s\S]+group "Pickup time"[\s\S]+combobox "Hour"[\s\S]+combobox "Minutes"/);

    for (const control of [calendarButton, date, hour, minute, send]) {
      const box = await control.boundingBox();
      assert.ok(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= viewport.width + 1,
        `Control outside the viewport or below 44px at ${viewport.width}px: ${JSON.stringify(box)}`);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    if (viewport.width >= 768) {
      await calendarButton.press('Enter');
      await calendar.waitFor();
      await page.waitForFunction(() => document.activeElement?.hasAttribute('data-bits-day'));
      const firstFocusedDay = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
      await page.keyboard.press('ArrowRight');
      assert.notEqual(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), firstFocusedDay);
      await page.keyboard.press('Enter');
      await calendar.waitFor({ state: 'hidden' });
      assert.match(await date.inputValue(), /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(requests.length, 1);
      await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Open calendar');
      await calendarButton.press('Enter');
      await calendar.waitFor();
      const heading = calendar.locator('[aria-live="polite"]');
      const selectedMonth = await heading.textContent();
      await calendar.getByRole('button', { name: 'Next month' }).click();
      assert.notEqual(await heading.textContent(), selectedMonth);
      await calendar.getByRole('button', { name: 'Previous month' }).click();
      assert.equal(await heading.textContent(), selectedMonth);
      await page.keyboard.press('Escape');
      await calendar.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Open calendar');
      await date.fill('');
      // Chromium date inputs expose keyboard-editable month/day/year segments.
      // The US English fixture uses month, day and year order.
      await date.focus();
      for (const key of ['1', '2', '1', '8', '2', '0', '2', '6']) await page.keyboard.press(key);
      assert.equal(await date.inputValue(), '2026-12-18');
      for (let tab = 0; tab < 4 && await date.evaluate(el => document.activeElement === el); tab++) {
        await page.keyboard.press('Tab');
      }
      assert.equal(await hour.evaluate(el => document.activeElement === el), true);
      await page.keyboard.press('9');
      await page.keyboard.press('9'); // Cycle from 9 AM to 9 PM in the native dropdown.
      assert.equal(await hour.inputValue(), '21');
      assert.equal(await send.isDisabled(), true);
      await page.keyboard.press('Tab');
      assert.equal(await minute.evaluate(el => document.activeElement === el), true);
      await page.keyboard.press('0');
      await page.keyboard.press('7');
      assert.equal(await minute.inputValue(), '07');
      assert.equal(requests.length, 1);
      await page.keyboard.press('Tab');
      assert.equal(await send.evaluate(el => document.activeElement === el), true);
      await page.keyboard.press('Enter');
    } else {
      await calendarButton.tap();
      await calendar.waitFor();
      const popupBox = await calendar.boundingBox();
      assert.ok(popupBox && popupBox.x >= 0 && popupBox.x + popupBox.width <= viewport.width + 1 &&
        popupBox.y >= 0 && popupBox.y + popupBox.height <= viewport.height + 1,
        `Calendar outside the ${viewport.width}×${viewport.height} viewport: ${JSON.stringify(popupBox)}`);
      await calendar.locator('[data-bits-day][data-today]').tap();
      await calendar.waitFor({ state: 'hidden' });
      assert.match(await date.inputValue(), /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(requests.length, 1);
      await date.fill('2026-12-18');
      await hour.selectOption('21');
      assert.equal(await send.isDisabled(), true);
      await minute.selectOption('07');
      assert.equal(requests.length, 1);
      await send.tap();
    }

    await page.getByRole('group', { name: 'Return time', exact: true }).waitFor();
    assert.deepEqual(requests[1].trip_schedule, { date: '2026-12-18', time: '21:07', time_kind: 'pickup' });
    assert.match(requests[1].message, /Friday, December 18, 2026[\s\S]+9:07\s*PM/);
    assert.equal(await date.count(), 0);
    assert.equal(await card.count(), 1);
    await input.fill('I want to return at 5:15 PM.');
    await input.press('Enter');
    await page.getByText('Thanks, I have your schedule.', { exact: true }).waitFor();
    assert.equal(requests[2].message, 'I want to return at 5:15 PM.');
    assert.equal(requests[2].trip_schedule, undefined);
    assert.equal(await card.count(), 0);
    await page.close();
    console.log(`PASS ${viewport.width}×${viewport.height}: calendar, named controls, required answers, explicit submit and manual fallback`);
  }
} finally {
  await browser.close();
}
