import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = new URL(process.argv[2] || 'http://127.0.0.1:43111/');
const browser = await chromium.launch({channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge'});
const locales = ['en', 'es', 'zh-Hans', 'zh-Hant', 'vi', 'tl', 'fa', 'ko', 'ru', 'ar'];
const rtl = new Set(['fa', 'ar']);
const catalog = Object.fromEntries(locales.map(locale => [locale, locale === 'en' ? {} : JSON.parse(readFileSync(
  new URL('../../infra/lambda/_shared/locales/' + locale + '.json', import.meta.url), 'utf8'))]));
const label = (lang, english) => catalog[lang][english] ?? english;
try {
  for (const width of [320, 1280]) {
    const phone = width === 320;
    const page = await browser.newPage({viewport: {width, height: phone ? 568 : 800}, isMobile: phone, hasTouch: phone});
    const errors = [], sent = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === base.origin) return route.continue();
      if (url.pathname.endsWith('/health')) return route.fulfill({json: {status: 'ok'}});
      if (url.pathname.endsWith('/conversations')) return route.fulfill({json: {id: 'local-rider-language'}});
      if (url.pathname.endsWith('/chat')) {
        const body = route.request().postDataJSON(); sent.push(body);
        return route.fulfill({json: {message: label(body.language, 'Please confirm ride details.'), attachments: []}});
      }
      return route.fulfill({json: []});
    });
    await page.goto(base.href);
    const welcome = page.locator('dialog[open]');
    await welcome.waitFor({timeout:12000}).catch(async error => {
      throw new Error([error.message, ...errors, (await page.locator('body').innerText()).slice(0,500)].join('\n'));
    });
    assert.equal(await welcome.locator('select option').count(), locales.length);
    await welcome.locator('select').selectOption('ar');
    assert.equal(await welcome.getAttribute('lang'), 'ar');
    assert.equal(await welcome.getAttribute('dir'), 'rtl');
    await welcome.getByRole('heading', {name: label('ar', 'Welcome to OPTIMAT')}).waitFor();
    await welcome.locator('select').selectOption('zh-Hant');
    await welcome.getByRole('button', {name: '開始使用'}).click();
    const input = page.locator('#chat-question');
    await input.fill('draft');
    await page.getByRole('button', {name: label('zh-Hant','Find accessible transportation')}).click();
    await page.locator('#trip-pickup').fill('Walnut Creek');
    await page.locator('#trip-destination').fill('Concord');
    if (phone) {
      // Emulate the keyboard without changing the CSS layout viewport.
      await page.evaluate(() => {
        Object.defineProperty(window.visualViewport, 'height', {configurable: true, value: 348});
        window.visualViewport.dispatchEvent(new Event('resize'));
      });
      await page.waitForFunction(() => document.querySelector('.page-shell').getBoundingClientRect().height === 348);
    }
    const brand = page.locator('.brand-button');
    const brandMenu = page.locator('.brand-button + div');
    for (const locale of locales) {
      const picker = page.locator('.chat-layout select').first();
      await picker.selectOption(locale);
      assert.equal(await page.locator('html').getAttribute('lang'), locale);
      assert.equal(await page.locator('html').getAttribute('dir'), rtl.has(locale) ? 'rtl' : 'ltr');
      assert.equal(await page.locator('#trip-pickup').inputValue(), 'Walnut Creek');
      assert.equal(await page.locator('#trip-destination').inputValue(), 'Concord');
      assert.equal(await input.inputValue(), 'draft');
      assert.equal(await page.getByRole('button', {name: label(locale, 'Send trip details')}).count(), 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      if (phone && locale === 'ar') {
        await brand.click();
        const menu = await brandMenu.boundingBox();
        assert.ok(menu && menu.x >= 0 && menu.x + menu.width <= width + 1, 'Arabic navigation fits the viewport');
        await brand.click();
      }
      if (phone) {
        const history = await page.locator('.chat-messages').boundingBox();
        assert.ok(history.height >= 80, locale + ': history height ' + history.height);
        const newChat = page.getByRole('button', {name: label(locale, 'New Chat'), exact: true});
        for (const control of [picker, newChat, input, page.getByRole('button', {name: label(locale, 'Send message'), exact: true})]) {
          const box = await control.boundingBox();
          assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width + 1 &&
            box.y >= 0 && box.y + box.height <= 349, locale + ': control outside visible viewport ' + JSON.stringify(box));
        }
        console.log(locale + ' keyboard open: ' + history.height + 'px of history');
      }
    }
    await page.getByRole('button', {name: label('ar', 'Send trip details')}).click();
    await page.getByText(label('ar', 'Please confirm ride details.'), {exact:true}).waitFor();
    assert.deepEqual(sent[0].trip_locations,{pickup:'Walnut Creek',destination:'Concord'});
    for (const locale of locales) {
      await page.locator('.chat-layout select').first().selectOption(locale);
      await input.fill(label(locale,'Your question'));
      if (phone) {
        await input.focus();
        const history = await page.locator('.chat-messages').boundingBox();
        assert.ok(history.height >= 80, locale + ': history height while typing ' + history.height);
        console.log(locale + ' typing: ' + history.height + 'px of history');
      }
      await page.getByRole('button', {name: label(locale,'Send message'),exact:true}).click();
      await page.waitForFunction(() => document.querySelector('#chat-question')?.getAttribute('aria-busy') === 'false');
      assert.equal(sent.at(-1).language,locale);
      assert.equal(sent.at(-1).message,label(locale,'Your question'));
    }
    await page.getByRole('button', {name: label('ar', 'New Chat'), exact: true}).click();
    await page.waitForFunction(() => !document.querySelector('#chat-question')?.disabled);
    assert.equal(await page.locator('.chat-layout select').first().inputValue(), 'ar');
    assert.equal(await page.getByText(label('ar', 'Please confirm ride details.'), {exact: true}).count(), 0);
    await page.reload();
    assert.equal(await page.locator('dialog[open] select').inputValue(), 'ar');
    assert.deepEqual(errors, []);
    await page.close();
    console.log('PASS ' + width + 'px: ten languages, preserved draft and locations, RTL, localized requests, persisted preference');
  }
} finally { await browser.close(); }
