// Local UI regression; all external services are mocked.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || 'http://127.0.0.1:43111/';
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
const cases = [
  ['Provider information', /provider.*provider.s name.*what I would like to know/i,
    'What is the provider’s name, and what would you like to know?'],
  ['Public transit or biking', /public transit or biking.*starting location, destination.*public transit or biking/i,
    'Where are you starting and going? Would you like public transit or biking?']
];
try {
  for (const width of [1280, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    const sent = [];
    let releaseResponse;
    let guide = '';
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(baseUrl).origin) return route.continue();
      if (url.pathname.endsWith('/health')) return route.fulfill({ json: { status: 'ok' } });
      if (url.pathname.endsWith('/conversations')) return route.fulfill({ json: { id: 'starter-test', messages: [] } });
      if (url.pathname.endsWith('/chat')) {
        sent.push(route.request().postDataJSON());
        if (releaseResponse) await new Promise(resolve => { releaseResponse.resolve = resolve; });
        return route.fulfill({ json: { message: guide || 'How can I help?', attachments: [] } });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto(baseUrl);
    await page.getByRole('button', { name: 'Get started', exact: true }).click();
    const input = page.getByRole('textbox', { name: 'Your question', exact: true });
    await page.waitForFunction(() => !document.querySelector('#chat-question')?.disabled);
    await input.fill('Keep my draft');
    await page.getByRole('button', { name: 'Find transportation', exact: true }).click();
    const form = page.getByRole('form', { name: 'Trip locations' });
    const pickup = form.getByRole('textbox', { name: /pickup/i });
    const destination = form.getByRole('textbox', { name: /destination/i });
    const sendTrip = form.getByRole('button', { name: 'Send trip details' });
    assert.equal(await sendTrip.isDisabled(), true);
    await pickup.fill('Danville Community Center');
    await destination.fill('   ');
    await destination.press('Enter');
    assert.equal(await sendTrip.isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Send message', exact: true }).isDisabled(), true);
    assert.equal(sent.length, 0);
    await destination.fill('Walnut Creek Library');
    guide = 'Confirm your locations below.';
    await sendTrip.click();
    await page.getByText(guide, { exact: true }).waitFor();
    assert.deepEqual(sent[0].trip_locations, { pickup: 'Danville Community Center', destination: 'Walnut Creek Library' });
    assert.equal(await input.inputValue(), 'Keep my draft');
    await page.getByRole('button', { name: 'New Chat', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('#chat-question')?.disabled);
    assert.equal(await form.count(), 0);
    for (const [label, expected, response] of cases) {
      const buttons = page.locator('[data-starter-choices] button');
      assert.equal(await buttons.count(), 3);
      for (const button of await buttons.all()) {
        const box = await button.boundingBox();
        assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= width);
      }
      await input.fill('Keep my draft');
      guide = response;
      releaseResponse = {};
      const action = page.getByRole('button', { name: label, exact: true });
      await action.focus();
      const requested = page.waitForRequest(request => request.url().endsWith('/chat'));
      await page.keyboard.press('Enter');
      await requested;
      await page.waitForFunction(() => document.querySelector('[data-starter-choices] button')?.disabled);
      for (const button of await buttons.all()) assert.equal(await button.isDisabled(), true);
      assert.match(sent.at(-1).message, expected);
      assert.equal(await input.inputValue(), 'Keep my draft');
      // Release the mocked response only after checking duplicate-request protection.
      for (let attempt = 0; !releaseResponse.resolve && attempt < 100; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.equal(typeof releaseResponse.resolve, 'function', 'Mock request must reach the response gate');
      releaseResponse.resolve();
      releaseResponse = null;
      await page.getByText(response, { exact: true }).waitFor();
      await page.waitForFunction(() => !document.querySelector('#chat-question')?.disabled);
      assert.equal(await input.inputValue(), 'Keep my draft');
      await page.getByRole('button', { name: 'New Chat', exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('#chat-question')?.disabled);
      assert.equal(await page.getByText(response, { exact: true }).count(), 0);
    }
    assert.equal(sent.length, 3);
    await input.fill('Can I ask a general question?');
    const freeTextRequest = page.waitForRequest(request => request.url().endsWith('/chat'));
    await input.press('Enter');
    await freeTextRequest;
    assert.equal(sent.at(-1).message, 'Can I ask a general question?');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    console.log(`PASS ${width}: three starter actions, follow-up rendering, keyboard, draft, request locking, new chat and free typing`);
    await page.close();
  }
} finally { await browser.close(); }
