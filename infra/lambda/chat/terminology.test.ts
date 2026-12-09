import assert from 'node:assert/strict';
import test from 'node:test';
import { guide, riderProgramName, riderRoutingDescription } from '../_shared/rider-terminology.js';
import { terminologyAnswer, terminologyPrompt } from './terminology.js';

test('all 45 concepts and their aliases resolve to the Word guide wording', () => {
  assert.equal(Object.keys(guide).length, 45);
  for (const entry of Object.values(guide)) {
    for (const name of [entry.label, ...entry.aliases]) {
      assert.equal(terminologyAnswer(`What does “${name}” mean?`), entry.definition, name);
    }
    assert.ok(terminologyPrompt.includes(entry.definition));
  }
});

test('ordinary questions, abbreviations, and comparisons use the approved meanings', () => {
  assert.equal(terminologyAnswer('What is One-Seat Regional Ride?'), guide.oneSeat.definition);
  assert.equal(terminologyAnswer('What does WAV stand for?'), guide.vehicle.definition);
  assert.equal(terminologyAnswer('Can you explain conditional eligibility?'), guide.someTrips.definition);
  assert.equal(terminologyAnswer('What’s the difference between door-to-door and door-through-door?'),
    guide.door.definition + ' ' + guide.throughDoor.definition);
  assert.equal(terminologyAnswer('Compare a PCA with a companion.'), guide.pca.definition + ' ' + guide.companion.definition);
});

test('actual trip facts, named-provider questions and compound requests stay in the normal flow', () => {
  for (const question of [
    'What is the fare?', 'What is the service area?', 'What is the destination?',
    'What is the cancellation deadline?', 'What is the fare for LINK?', 'What does a PCA cost?',
    'Does Mobility Matters offer door-through-door?', 'Am I ADA paratransit certified?',
    'What is a shared ride and can you find one for me?', 'What does PCA mean? Can mine ride free?',
    'I need a recurring trip.', 'A service animal', 'Compare LINK and One Seat Ride.',
  ]) assert.equal(terminologyAnswer(question), undefined, question);
});

test('chat cards explain recorded routing values and preserve unknowns and official names', () => {
  for (const [input, expected] of [
    ['door-to-door', guide.door.definition], ['Door through door service', guide.throughDoor.definition],
    ['curb_to_curb', guide.curb.definition], ['fixed-routes', guide.fixedRoute.label],
    ['Flexible pickup', 'Flexible pickup'], [null, ''],
  ]) assert.equal(riderRoutingDescription(input), expected);
  assert.equal(riderProgramName('One-Seat Regional Ride'), guide.oneSeat.label);
  assert.equal(riderProgramName('WestCAT Senior Dial-a-Ride'), 'WestCAT Senior Dial-a-Ride');
});
