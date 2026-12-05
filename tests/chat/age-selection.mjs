// Run against the local dev server. All external API/map requests are stubbed.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || 'http://127.0.0.1:43111/';
const options = [
  { id: 'under_18', label: 'Under 18' }, { id: '18_49', label: '18–49' },
  { id: '50_54', label: '50–54' }, { id: '55_59', label: '55–59' },
  { id: '60_64', label: '60–64' }, { id: '65_plus', label: '65+' },
];
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
try {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 320, height: 568 }]) {
    const page = await browser.newPage({ viewport });
    const requests = [];
    let rejectFirst = true;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(baseUrl).origin) return route.continue();
      if (url.pathname.endsWith('/health')) return route.fulfill({ json: { status: 'ok' } });
      if (url.pathname.endsWith('/conversations')) return route.fulfill({ json: { id: 'age-test', messages: [] } });
      if (url.pathname.endsWith('/chat')) {
        const body = route.request().postDataJSON();
        requests.push(body);
        if (body.rider_answers) {
          await new Promise(resolve => setTimeout(resolve, 150));
          if (rejectFirst) {
            rejectFirst = false;
            return route.fulfill({ status: 500, json: { error: 'Could not save age range. Please try again.' } });
          }
          return route.fulfill({ json: { message: 'Thanks. What city do you live in?', attachments: [], age_range: body.rider_answers.age } });
        }
        if (body.message === 'I am 70 years old.') return route.fulfill({ json: { message: 'Thanks for the correction.', attachments: [], age_range: null } });
        return route.fulfill({ json: { message: 'Which age range are you in?', attachments: [{ type: 'age_choices', data: { options } }, { type: 'rider_answer_group', data: { id: 'age-group', age: true, questionIds: [], residence: false } }], age_range: null } });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto(baseUrl);
    await page.getByRole('button', { name: 'Get started', exact: true }).click();
    const input = page.getByRole('textbox', { name: 'Your question', exact: true });
    await page.waitForFunction(() => !document.querySelector('#chat-question')?.disabled);
    await input.fill('I need a ride');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    const form = page.getByRole('form', { name: 'Rider questions' });
    const age = form.getByRole('group', { name: 'Choose your age range' });
    await form.waitFor();
    assert.equal(await age.getByRole('button').count(), 7);
    assert.equal(await form.evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
    const send = form.getByRole('button', { name: 'Send answers' });
    assert.equal(await send.isDisabled(), true);
    await input.fill('Keep my draft');
    const band = age.getByRole('button', { name: '60–64', exact: true });
    await band.press('Enter');
    assert.equal(await band.getAttribute('aria-pressed'), 'true');
    assert.equal(requests.length, 1, 'Selecting an answer does not submit');
    await send.click();
    await page.getByRole('alert').filter({ hasText: 'Could not save age range' }).waitFor();
    assert.equal(await band.getAttribute('aria-pressed'), 'true');
    assert.equal(await send.isEnabled(), true);
    await age.getByRole('button', { name: '65+', exact: true }).click();
    await send.click();
    await page.getByText('Answers sent.', { exact: true }).waitFor();
    assert.deepEqual(requests.at(-1).rider_answers, { group_id: 'age-group', age: '65_plus', binary: [] });
    assert.equal(await input.inputValue(), 'Keep my draft');
    assert.equal(await send.count(), 0);
    await page.getByRole('button', { name: 'New Chat', exact: true }).click();
    assert.equal(await form.count(), 0);
    console.log(`PASS ${viewport.width}: age options, keyboard, retry, changing choices, draft preservation and reset`);
    await page.close();
  }
} finally {
  await browser.close();
}
