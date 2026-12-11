import assert from 'node:assert/strict';
import test from 'node:test';
import { checkProviderClaims } from './provider-claims.js';
import { bookingGuidance } from './booking-guidance.js';

const program = { provider_name: 'Cedar Ride', fare: { cost: '$3.25 per rider per one-way trip.' },
  eligibility_reqs: 'Riders must live in Concord and be 65 or older.' };
const info = (provider: object) => [{ type: 'provider_info', data: provider }];
const question = 'How much is a ride and who can use the service?';

test('fare checks retain all units, enforce standalone quotes and preserve the other rider question', () => {
  const quote = 'Cedar Ride — Cost for the ride: $3.25 per rider per one-way trip.';
  const complete = quote + '\nYou may qualify if you live in Concord and are 65 or older; the provider decides.';
  assert.equal(checkProviderClaims(question, complete, info(program)), null);
  for (const draft of [quote, complete.replace('per rider ', ''), complete.replace('one-way', 'round-trip'),
    complete.replace('trip.', 'trip. You pay $1 per month.')]) {
    const issue = checkProviderClaims(question, draft, info(program));
    assert.ok(issue);
    assert.ok(issue.fallback.includes(program.fare.cost));
    assert.ok(issue.fallback.includes(program.eligibility_reqs));
  }
  const flat = info({ ...program, fare: { cost: '$3.00' } });
  assert.ok(checkProviderClaims('What is the fare?', 'The fare is $3.00 per month.', flat));
  assert.ok(checkProviderClaims('What is the fare?', 'One-way fare: $3.00', flat));
  assert.equal(checkProviderClaims('What is the fare?', 'Cost for the ride: $3.00', flat), null);
});

test('application instructions depend on the named provider, including legacy and negative records', () => {
  const instruction = 'Apply online before your first ride.';
  for (const required of [null, false, undefined]) {
    const data = info({ ...program, booking: { application: { required, instructions: 'Call the office.' } } });
    for (const draft of [instruction, 'Fill out a form before you book.', 'Complete intake.']) {
      const issue = checkProviderClaims('Can I ride?', draft, data);
      assert.ok(issue);
      assert.doesNotMatch(issue.fallback, /apply|form|intake/i);
    }
  }
  assert.equal(checkProviderClaims('How do I apply?', instruction, info({ ...program, booking: { application: { required: true } } })), null);
  assert.equal(checkProviderClaims('How do I apply?', instruction, info({ ...program, eligibility_reqs: 'Riders must submit an application.' })), null);
  assert.ok(checkProviderClaims('How do I apply?', instruction, []));
  const other = { ...program, provider_name: 'Other Ride', booking: { application: { required: true } } };
  assert.ok(checkProviderClaims('Compare both programs.', 'Other Ride: Apply online.\nCedar Ride: Apply online.', [{ type: 'provider_info', data: [program, other] }]));
});

test('named booking guidance answers fare and application together without assuming a process', () => {
  const reply = bookingGuidance('How much does Mobility Matters cost and must I apply?', {
    ...program, provider_name: 'Mobility Matters', booking: { application: { required: null, processing_time: '30 days' } } });
  assert.ok(reply?.includes(program.fare.cost));
  assert.doesNotMatch(reply!, /processing time|30 days|complete a form/i);
});
