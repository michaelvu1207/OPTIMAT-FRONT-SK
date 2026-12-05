// Local UI regression with all external services stubbed.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const baseUrl = process.argv[2] || 'http://127.0.0.1:43111/';
const options = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'declined', label: 'Would rather not say' }];
const questions = [{ id: 'disability-question', question: 'Do you have a disability?' }, { id: 'veteran-question', question: 'Are you a veteran?' }];
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
try {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 320, height: 568 }]) {
    const page = await browser.newPage({ viewport });
    const requests = [];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(baseUrl).origin) return route.continue();
      if (url.pathname.endsWith('/health')) return route.fulfill({ json: { status: 'ok' } });
      if (url.pathname.endsWith('/conversations')) return route.fulfill({ json: { id: 'binary-test', messages: [] } });
      if (url.pathname.endsWith('/chat')) {
        const body = route.request().postDataJSON(); requests.push(body);
        if (body.rider_answers) return route.fulfill({ json: { message: 'Thank you for your answers.', attachments: [] } });
        return route.fulfill({ json: { message: 'Please fill out the questions below.', attachments: [
          { type: 'yes_no_choices', data: { questions, options } },
          { type: 'age_choices', data: { options: [{ id: '65_plus', label: '65+' }] } },
          { type: 'rider_answer_group', data: { id: 'rider-group', age: true, residence: true, questionIds: questions.map(question => question.id) } },
        ] } });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto(baseUrl);
    await page.getByRole('button', { name: 'Get started', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('#chat-question')?.disabled);
    const input = page.getByRole('textbox', { name: 'Your question', exact: true });
    await input.fill('Check my eligibility');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    const form = page.getByRole('form', { name: 'Rider questions' });
    const disability = form.getByRole('group', { name: questions[0].question, exact: true });
    const veteran = form.getByRole('group', { name: questions[1].question, exact: true });
    const submit = form.getByRole('button', { name: 'Send answers' });
    await disability.waitFor();
    assert.equal(await disability.getByRole('button').count(), 3);
    assert.equal(await form.evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
    await form.getByRole('button', { name: '65+', exact: true }).click();
    await disability.getByRole('button', { name: 'Would rather not say', exact: true }).press('Enter');
    await form.getByRole('textbox', { name: 'What city do you live in?' }).fill(' Richmond ');
    assert.equal(await submit.isDisabled(), true);
    assert.match(await form.getByRole('status').innerText(), /Are you a veteran/);
    await input.fill('Keep my draft');
    await input.press('Enter');
    assert.equal(requests.length, 1, 'Incomplete form cannot send through the composer');
    await veteran.getByRole('button', { name: 'No', exact: true }).click();
    assert.equal(requests.length, 1, 'Completing the form does not send automatically');
    await submit.click();
    await page.getByText('Thank you for your answers.', { exact: true }).waitFor();
    assert.deepEqual(requests[1].rider_answers, {
      group_id: 'rider-group', age: '65_plus', residence: 'Richmond',
      binary: [{ question_id: questions[0].id, answer: 'declined' }, { question_id: questions[1].id, answer: 'no' }],
    });
    assert.equal(await input.inputValue(), 'Keep my draft');
    console.log(`PASS ${viewport.width}: grouped age, city, disability and veteran choices, missing-answer prompt and single send`);
    await page.close();
  }
} finally { await browser.close(); }
