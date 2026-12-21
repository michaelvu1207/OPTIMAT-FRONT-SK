import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { isRiderLanguage, languages, riderDirection, riderText, type RiderLanguage } from '../_shared/rider-language.js';
import { localizeReply, translateLines } from './language.js';

const client = new BedrockRuntimeClient({});
function response(lines: string[]) {
  return { stopReason: 'end_turn', output: { message: { content: [{ text: JSON.stringify(lines) }] } } };
}

test('Tagalog eligibility uses the passenger role and preserves a provider name containing Riders', async t => {
  t.mock.method(client, 'send', (async (command: any) => {
    assert.deepEqual(JSON.parse(command.input.messages[0].content[0].text), ['⟦1⟧ serves ⟦2⟧.']);
    return response(['Naglilingkod ang ⟦1⟧ sa ⟦2⟧.']);
  }) as any);
  assert.deepEqual(await translateLines(client, 'model', 'tl', ['City Riders serves riders.'], ['City Riders']),
    ['Naglilingkod ang City Riders sa mga pasahero.']);
});

test('supported locales have distinct Simplified and Traditional Chinese and known safety copy', () => {
  assert.equal(Object.keys(languages).length, 10);
  assert.equal(isRiderLanguage('toString'), false);
  assert.equal(isRiderLanguage('zh'), false);
  for (const language of Object.keys(languages) as RiderLanguage[]) {
    assert.ok(isRiderLanguage(language));
    if (language !== 'en') assert.notEqual(riderText(language, 'You may qualify'), 'You may qualify');
  }
  assert.notEqual(riderText('zh-Hans','Would rather not say'), riderText('zh-Hant','Would rather not say'));
});

test('the new rider catalogs cover all existing labels and keep interpolation markers', () => {
  const catalog = (locale: string): Record<string, string> => JSON.parse(readFileSync(
    new URL(`../_shared/locales/${locale}.json`, import.meta.url), 'utf8',
  ));
  const keys = Object.keys(catalog('es')).sort();
  for (const language of ['ko', 'ru', 'ar'] as const) {
    assert.deepEqual(Object.keys(catalog(language)).sort(), keys);
    for (const key of keys) {
      const value = riderText(language, key);
      assert.notEqual(value, key, `${language}: ${key}`);
      assert.deepEqual(value.match(/\{\w+\}/g)?.sort(), key.match(/\{\w+\}/g)?.sort());
    }
    assert.equal(riderDirection(language), language === 'ar' ? 'rtl' : 'ltr');
  }
  assert.equal(riderDirection('fa'), 'rtl');
});

test('translation protects fares, names, phones and official URLs and rejects a changed amount', async t => {
  const source = 'Call LINK at 925-111-2222. Fare: $2. See https://example.com/a';
  let corrupt = false;
  t.mock.method(client, 'send', (async (command: any) => {
    const lines: string[] = JSON.parse(command.input.messages[0].content[0].text);
    assert.doesNotMatch(lines[0], /LINK|925|\$2|https:/);
    return response([corrupt ? lines[0] + ' $4' : lines[0].replace('Call', 'Llame a')]);
  }) as any);
  assert.equal((await translateLines(client, 'model', 'es', [source], ['LINK']))[0], source.replace('Call','Llame a'));
  corrupt = true;
  await assert.rejects(translateLines(client, 'model', 'es', [source], ['LINK']), /protected value/);
});

test('localized questions keep their canonical text and question IDs; known labels need no model', async t => {
  t.mock.method(client, 'send', () => { throw new Error('Unnecessary network call'); });
  const q = {id:'v',question:'Are you a veteran?',localizedQuestion:''};
  const reply = await localizeReply(client,'model','zh-Hant','What city do you live in?',
    [{type:'yes_no_choices', data:{questions:[q]}}]);
  assert.equal(reply, '您住在哪個城市？');
  assert.equal(q.question, 'Are you a veteran?');
  assert.equal(q.localizedQuestion, '您是退伍軍人嗎？');
  assert.equal(q.id, 'v');
});

test('the translation service cannot separate a compound fare from its passenger and direction', async t => {
  t.mock.method(client, 'send', (async (command: any) => {
    const lines = JSON.parse(command.input.messages[0].content[0].text);
    assert.deepEqual(lines, ['⟦1⟧', '⟦1⟧']);
    return response(lines);
  }) as any);
  for (const lang of Object.keys(languages).filter(key => key !== 'en') as RiderLanguage[]) {
    const result = await translateLines(client, 'model', lang, ['$3.25 per passenger per one-way ride', '$7 per rider per round trip']);
    assert.deepEqual(result, [
      riderText(lang, '{amount} per person, one way').replace('{amount}', '$3.25'),
      riderText(lang, '{amount} per person, round trip').replace('{amount}', '$7'),
    ]);
  }
});
