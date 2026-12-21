import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import pg from 'pg';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { GeoPlacesClient } from '@aws-sdk/client-geo-places';
import { handler } from './index.js';
import { executeFindProviders } from './tools.js';
import { MAX_MODEL_REQUEST_BYTES } from './model-payload.js';

test('server date and typed refusal override incorrect model search arguments and persist', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-16T20:00:00Z') });
  const providers = [{ provider_name: 'Synthetic ADA option', provider_type: 'ADA Paratransit', eligibility_reqs: 'Requires ADA eligibility.',
    service_zone: { type: 'Polygon', coordinates: [[[-123, 37], [-121, 37], [-121, 39], [-123, 39], [-123, 37]]] } }];
  mockDatabase(t, providers);
  let stored: any;
  t.mock.method(pg.Pool.prototype, 'query', (async (sql: string, values: any[]) => {
    if (sql.startsWith('INSERT INTO optimat.chat_trip_state')) stored = JSON.parse(values[1]);
    return { rows: sql.startsWith('SELECT id FROM') ? [{ id: 'local-test' }] : sql.startsWith('SELECT * FROM optimat.providers') ? providers : [] };
  }) as any);
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    assert.match(command.input.system[0].text, /AUTHORITATIVE TRAVEL DATE: 2026-11-20 \(Friday/);
    assert.match(command.input.system[0].text, /"answer":"declined"/);
    if (++calls === 1) return toolResponse('find_providers', {
      source_address: '3815 Lakeside Dr, Richmond', destination_address: '365 Lennon Ln, Walnut Creek',
      travel_date: '2026-11-21', departure_time: '12:00', return_time: '15:00', trip_type: 'round_trip',
      rider_eligibility: { age: 65, residence_city: 'San Pablo', disabled: true },
    });
    if (calls === 2) return toolResponse('assess_eligibility', { assessments: [{ provider_name: 'Synthetic ADA option', verdict: 'verification_required', reason: 'Provider must verify ADA eligibility.' }] });
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'Your trip date is Friday, November 20, 2026. Confirm eligibility with the provider.' }] } } };
  }) as any);
  const result = await sendLocalMessage('I need a trip from 3815 Lakeside Dr, Richmond to 365 Lennon Ln, Walnut Creek next Friday, leaving at 12pm and returning at 3pm. I am a San Pablo resident, age 65+. I would rather not say whether I have a disability.');
  const search = result.attachments.find((a: any) => a.metadata?.tool_name === 'find_providers').data;
  assert.equal(search.travel_date, '2026-11-20');
  assert.equal(search.rider_eligibility.disabled, null);
  assert.equal(search.candidates.length, 1);
  assert.equal(stored.travel_date.iso, '2026-11-20');
  assert.equal(stored.rider_eligibility.disabled, null);
  assert.deepEqual(stored.rider_eligibility.declined_facts, ['disabled']);
});

test('stored travel date survives a later turn without recalculating its relative phrase', async (t) => {
  mockDatabase(t);
  const travel_date = { raw: 'next Friday', iso: '2026-11-20', display: 'Friday, November 20, 2026', error: null };
  t.mock.method(pg.Pool.prototype, 'query', (async (sql: string) => ({ rows:
    sql.startsWith('SELECT id FROM') ? [{ id: 'local-test' }] : sql.startsWith('SELECT trip FROM') ? [{ trip: { travel_date } }] : [] })) as any);
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    assert.match(command.input.system[0].text, /AUTHORITATIVE TRAVEL DATE: 2026-11-20/);
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'Which city do you live in?' }] } } };
  }) as any);
  await sendLocalMessage('Please keep the same trip.');
});

test('invalid weekday/date input is clarified without allowing the model to guess', async (t) => {
  mockDatabase(t);
  t.mock.method(BedrockRuntimeClient.prototype, 'send', () => { throw new Error('Must not ask the model to resolve a calendar conflict'); });
  const result = await sendLocalMessage('Please travel on Friday, November 21, 2026.');
  assert.match(result.message, /Saturday, November 21, 2026/);
  assert.match(result.message, /Did you mean/);
});

test('incorrect model date prose is repaired once then falls back to the verified date', async (t) => {
  mockDatabase(t);
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async () => {
    calls++;
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'November 20, 2026 is a Thursday. Did you mean Friday November 21, 2026?' }] } } };
  }) as any);
  const result = await sendLocalMessage('Use November 20, 2026 for my trip.');
  assert.equal(calls, 2);
  assert.match(result.message, /Friday, November 20, 2026/);
  assert.doesNotMatch(result.message, /Thursday|November 21/);
});

function mockDatabase(t: TestContext, providers: unknown[] = []) {
  t.mock.method(pg.Pool.prototype, 'query', (async (sql: string) => {
    if (sql.startsWith('SELECT id FROM')) return { rows: [{ id: 'local-test' }] };
    if (sql.startsWith('SELECT * FROM optimat.providers')) return { rows: providers };
    return { rows: [] };
  }) as any);
  t.mock.method(GeoPlacesClient.prototype, 'send', (async () => ({
    ResultItems: [{ Title: 'Synthetic local location', Position: [-122.3, 37.8] }],
  })) as any);
}

async function sendLocalMessage(message: string, age_range?: string, trip_schedule?: unknown) {
  const result = await handler({
    requestContext: { http: { method: 'POST' } }, rawPath: '/chat', headers: {},
    body: JSON.stringify({ conversation_id: 'local-test', message, age_range, trip_schedule }),
  } as any) as { statusCode: number; body: string };
  assert.equal(result.statusCode, 200);
  return JSON.parse(result.body);
}

function toolResponse(name: string, input: unknown) {
  return { stopReason: 'tool_use', output: { message: { content: [{ toolUse: { toolUseId: name, name, input } }] } } };
}

function mockStatefulConversation(t: TestContext, initial: Record<string, unknown> = {}) {
  let trip = initial;
  const history: Array<{ role: string; content: string }> = [];
  t.mock.method(pg.Pool.prototype, 'query', (async (sql: string, values: any[] = []) => {
    if (sql.startsWith('SELECT id FROM')) return { rows: [{ id: 'local-test' }] };
    if (sql.startsWith('SELECT trip FROM')) return { rows: [{ trip: structuredClone(trip) }] };
    if (sql.startsWith('SELECT role, content FROM')) return { rows: structuredClone(history) };
    if (sql.startsWith('INSERT INTO optimat.chat_trip_state')) trip = JSON.parse(values[1]);
    if (sql.startsWith('INSERT INTO optimat.messages')) history.push({ role: values[1], content: values[2] });
    return { rows: [] };
  }) as any);
  return () => trip as any;
}

test('confirmed addresses lead to date and time controls; selections persist independently of message text', async t => {
  const saved = mockStatefulConversation(t, {
    confirmed_pickup: '200 Ygnacio Valley Rd, Walnut Creek',
    destination_verification: { status: 'pending', query: 'Walnut Creek Medical Center' },
  });
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    calls++;
    if (calls === 1) {
      return { stopReason: 'end_turn', output: { message: { content: [{ text: 'What date would you like to travel? What time do you need to arrive?' }] } } };
    }
    assert.match(command.input.system[0].text, /AUTHORITATIVE TRAVEL DATE: 2026-12-18/);
    if (calls === 2) {
      assert.match(command.input.system[0].text, /"arrival":"09:45"/);
      assert.doesNotMatch(command.input.system[0].text, /"pickup":"09:45"/);
      return { stopReason: 'end_turn', output: { message: { content: [{ text: 'What pickup time would you like?' }] } } };
    }
    assert.match(command.input.system[0].text, /"pickup":"08:13","arrival":"09:45"/);
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'Would you like a one-way trip?' }] } } };
  }) as any);

  const asked = await sendLocalMessage('Use 1425 S Main St, Walnut Creek as my destination.');
  assert.deepEqual(asked.attachments.find((a: any) => a.type === 'trip_schedule')?.data, { date: true, time: 'arrival' });
  const result = await handler({
    requestContext: { http: { method: 'POST' } }, rawPath: '/chat', headers: {},
    body: JSON.stringify({ conversation_id: 'local-test', message: 'Travel date and arrival time selected',
      trip_schedule: { date: '2026-12-18', time: '09:45', time_kind: 'arrival' } }),
  } as any) as { statusCode: number; body: string };
  assert.equal(result.statusCode, 200);
  assert.deepEqual(JSON.parse(result.body).attachments.find((a: any) => a.type === 'trip_schedule')?.data, { date: false, time: 'pickup' });
  await sendLocalMessage('My pickup time is 08:13.');
  assert.equal(saved().travel_date.iso, '2026-12-18');
  assert.equal(saved().trip_time.pickup, '08:13');
  assert.equal(saved().trip_time.arrival, '09:45');
});

test('Walnut Creek trip asks for a calendar after both confirmations despite repeated address lookups', async t => {
  const pickup = 'Walnut Creek Medical Center, 1425 S Main St, Walnut Creek, CA 94596';
  const destination = 'BART-Walnut Creek, 200 Ygnacio Valley Rd, Walnut Creek, CA 94596';
  const saved = mockStatefulConversation(t);
  let locationLookups = 0;
  t.mock.method(GeoPlacesClient.prototype, 'send', (async (command: any) => {
    locationLookups++;
    const address = command.input.QueryText.includes('Medical Center') ? pickup : destination;
    return { ResultItems: [{ Title: address.split(',')[0], Address: { Label: address },
      Position: [-122.05, 37.9], PlaceType: 'PointOfInterest' }] };
  }) as any);
  const dateQuestion = 'What date would you like to travel?';
  const dateReply = { stopReason: 'end_turn', output: { message: { content: [{ text: dateQuestion }] } } };
  let assistantTurns = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    switch (++assistantTurns) {
      case 2:
        return { stopReason: 'tool_use', output: { message: { content: [
          { toolUse: { toolUseId: 'check-pickup', name: 'search_addresses_from_user_query', input: { role: 'pickup', user_query: pickup } } },
          { toolUse: { toolUseId: 'check-destination', name: 'search_addresses_from_user_query', input: { role: 'destination', user_query: destination } } },
          { toolUse: { toolUseId: 'verify-destination', name: 'verify_destination_address', input: { user_query: destination } } },
        ] } } };
      case 3: {
        const results = command.input.messages.at(-1).content;
        assert.equal(results.length, 3);
        for (const result of results) assert.match(result.toolResult.content[0].text, /has confirmed both addresses/);
        return dateReply;
      }
      default: return dateReply;
    }
  }) as any);

  const started = await handler({
    requestContext: { http: { method: 'POST' } }, rawPath: '/chat', headers: {},
    body: JSON.stringify({ conversation_id: 'local-test', message: 'Find accessible transportation',
      trip_locations: { pickup, destination } }),
  } as any) as { statusCode: number; body: string };
  assert.equal(started.statusCode, 200);
  assert.deepEqual(JSON.parse(started.body).attachments.map((item: any) => item.data.role), ['pickup', 'destination']);

  const afterPickup = await sendLocalMessage(`Use ${pickup} as my pickup.`);
  assert.match(afterPickup.message, /confirm your destination/i);
  assert.equal(afterPickup.attachments.some((item: any) => item.type === 'trip_schedule'), false);

  const afterDestination = await sendLocalMessage(`Use ${destination} as my destination.`);
  assert.equal(afterDestination.message, dateQuestion);
  assert.deepEqual(afterDestination.attachments, [{ type: 'trip_schedule', data: { date: true } }]);
  assert.equal(locationLookups, 2);
  assert.equal(saved().confirmed_pickup, pickup);
  assert.equal(saved().destination_verification.status, 'user_provided');
  assert.equal(saved().destination_verification.address, destination);
});

test('malformed schedule selections are rejected before using the database or model', async () => {
  for (const trip_schedule of [null, {}, { date: '2026-02-30' }, { time: '24:00', time_kind: 'pickup' },
    { time: '10:30' }, { date: '2026-12-18', time_kind: 'arrival' }]) {
    const result = await handler({
      requestContext: { http: { method: 'POST' } }, rawPath: '/chat', headers: {},
      body: JSON.stringify({ conversation_id: 'local-test', message: 'Schedule selection', trip_schedule }),
    } as any) as { statusCode: number };
    assert.equal(result.statusCode, 400);
  }
});

test('a calendar-only answer preserves the typed arrival time and a return selection persists separately', async t => {
  const saved = mockStatefulConversation(t);
  const prompts: string[] = [];
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    prompts.push(command.input.system[0].text);
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'What time would you like to return?' }] } } };
  }) as any);
  await sendLocalMessage('I need to arrive by 09:45.');
  const result = await sendLocalMessage('Travel date selected', undefined, { date: '2026-12-18' });
  assert.match(prompts[1], /"arrival":"09:45"/);
  assert.deepEqual(result.attachments.find((item: any) => item.type === 'trip_schedule')?.data, { date: false, time: 'return' });
  await sendLocalMessage('Return time selected', undefined, { time: '17:30', time_kind: 'return' });
  assert.equal(saved().trip_time.arrival, '09:45');
  assert.equal(saved().trip_time.return, '17:30');
  assert.equal(saved().trip_time.pickup, undefined);
});

test('travel date, clarified time and typed refusal survive together across follow-up turns', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-18T20:00:00Z') });
  const saved = mockStatefulConversation(t);
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    const prompt = command.input.system[0].text;
    assert.match(prompt, /AUTHORITATIVE TRAVEL DATE: 2026-11-20/);
    assert.match(prompt, /"pickup":"noon"/);
    assert.match(prompt, /"answer":"declined"/);
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'Which city do you live in?' }] } } };
  }) as any);
  await sendLocalMessage('I need a ride next Friday at noon. I would rather not say whether I have a disability.');
  assert.equal(saved().trip_time.pending, 'noon');
  assert.equal(saved().travel_date.iso, '2026-11-20');
  await sendLocalMessage('noon is my requested pickup time.');
  await sendLocalMessage('Please keep the same trip.');
  assert.equal(saved().travel_date.iso, '2026-11-20');
  assert.equal(saved().trip_time.pickup, 'noon');
  assert.deepEqual(saved().rider_eligibility.declined_facts, ['disabled']);
});

test('calendar clarification takes precedence over ambiguous time without losing the date error', async t => {
  const saved = mockStatefulConversation(t);
  t.mock.method(BedrockRuntimeClient.prototype, 'send', () => { throw new Error('Calendar conflict must be clarified first'); });
  const result = await sendLocalMessage('I need a ride on Friday, November 21, 2026 at noon.');
  assert.match(result.message, /Saturday, November 21, 2026/);
  assert.equal(result.attachments.some((item: any) => item.type === 'time_choices'), false);
  assert.ok(saved().travel_date.error);
});

test('multi-turn pickup clarification is saved, reused by reminders and protected from repeated tool calls', async t => {
  const saved = mockStatefulConversation(t);
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    calls++;
    assert.match(command.input.system[0].text, /"pickup":"noon"/);
    if (calls === 2) return toolResponse('clarify_trip_time', { time: '12:00 PM' });
    if (calls === 3) {
      const result = JSON.parse(command.input.messages.at(-1).content[0].toolResult.content[0].text);
      assert.equal(result.known, true);
      assert.equal(result.meaning, 'pickup');
    }
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'Thanks. What city do you live in?' }] } } };
  }) as any);
  const first = await sendLocalMessage('I need a ride from Danville to Walnut Creek tomorrow at noon.');
  assert.equal(calls, 0);
  assert.ok(first.attachments.some((item: any) => item.type === 'time_choices'));
  await sendLocalMessage('noon is my requested pickup time.');
  const reminder = await sendLocalMessage('I still need a ride tomorrow at noon.');
  assert.equal(calls, 3);
  assert.equal(reminder.attachments.some((item: any) => item.type === 'time_choices'), false);
  assert.equal(saved().trip_time.pickup, 'noon');
  const newTrip = await sendLocalMessage('I need another ride tomorrow at noon.');
  assert.equal(calls, 3);
  assert.ok(newTrip.attachments.some((item: any) => item.type === 'time_choices'));
  assert.equal(saved().trip_time.pickup, undefined);
});

test('arrival button wording is persisted without inventing pickup time', async t => {
  const saved = mockStatefulConversation(t);
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    assert.match(command.input.system[0].text, /"arrival":"noon"/);
    assert.doesNotMatch(command.input.system[0].text, /"pickup":"noon"/);
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'What pickup time would you like?' }] } } };
  }) as any);
  await sendLocalMessage('I need a ride tomorrow at noon.');
  await sendLocalMessage('I need to arrive by noon. This is not my pickup time.');
  const reply = await sendLocalMessage('I still need a ride tomorrow at noon.');
  assert.equal(reply.attachments.some((item: any) => item.type === 'time_choices'), false);
  assert.equal(saved().trip_time.arrival, 'noon');
  assert.equal(saved().trip_time.pickup, undefined);
});

test('explicit corrections replace previously stored search facts before inference and persistence', async t => {
  const saved = mockStatefulConversation(t, { rider_eligibility: { age: 70, residence_city: 'Danville', disabled: false, veteran: false } });
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    assert.match(command.input.system[0].text, /disabled=true/);
    assert.match(command.input.system[0].text, /veteran=true/);
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'Thank you for correcting those details.' }] } } };
  }) as any);
  await sendLocalMessage('Actually I have a disability and I am a veteran.');
  assert.equal(saved().rider_eligibility.disabled, true);
  assert.equal(saved().rider_eligibility.veteran, true);
  assert.deepEqual(saved().binary_questions.map((question: any) => question.answer), ['yes', 'yes']);
});

test('Walnut Creek full handler asks both mandatory facts even when the model ignores the tool error', async (t) => {
  mockDatabase(t);
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async () => ++calls === 1
    ? toolResponse('find_providers', {
      source_address: '317 Dogwood Dr, Walnut Creek', destination_address: '301 Lennon Lane, Walnut Creek',
      travel_date: '2026-10-09', departure_time: '12:00', return_time: '14:00', rider_eligibility: {},
    })
    : { stopReason: 'end_turn', output: { message: { content: [{ text: 'Incorrect model recommendation.' }] } } }) as any);
  const result = await sendLocalMessage('Hi, I am planning a trip from 317 Dogwood Dr in Walnut Creek to 301 Lennon Lane in Walnut Creek and am departing tomorrow at 12pm and returning at 2pm.');
  assert.match(result.message, /Which age range.*What city/);
  assert.doesNotMatch(result.message, /ADA/);
  assert.deepEqual(result.attachments.map((item: any) => item.type), ['age_choices', 'rider_answer_group']);
  assert.deepEqual(result.attachments[0].data.options.map((x: any) => x.id), ['under_18', '18_49', '50_54', '55_59', '60_64', '65_plus']);
});

test('button selections are saved as age ranges before the model answers', async (t) => {
  mockDatabase(t);
  const queries: Array<{ sql: string; values: any[] }> = [];
  t.mock.method(pg.Pool.prototype, 'query', (async (sql: string, values: any[]) => {
    queries.push({ sql, values });
    return { rows: sql.startsWith('SELECT id FROM') ? [{ id: 'local-test' }] : [] };
  }) as any);
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    const prompt = command.input.system[0].text;
    assert.match(prompt, /age_range=60_64/);
    assert.match(prompt, /exact age is unknown/);
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'Thanks. What city do you live in?' }] } } };
  }) as any);
  const result = await sendLocalMessage('My age range is 60–64.', '60_64');
  assert.equal(result.attachments.some((x: any) => x.type === 'age_choices'), false);
  const saved = queries.find(x => x.sql.startsWith('INSERT INTO optimat.chat_trip_state'));
  assert.deepEqual(JSON.parse(saved!.values[1]).rider_eligibility, { age_range: '60_64' });
});

test('prose age questions get buttons without requiring a tool call', async (t) => {
  mockDatabase(t);
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async () => ({ stopReason: 'end_turn', output: { message: { content: [{ text: 'Which age range are you in?' }] } } })) as any);
  const result = await sendLocalMessage('I need a ride.');
  assert.equal(result.attachments[0].type, 'age_choices');
});

test('the age-choice tool returns one structured choice set', async (t) => {
  mockDatabase(t);
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async () => ++calls === 1
    ? toolResponse('ask_age_range', {})
    : { stopReason: 'end_turn', output: { message: { content: [{ text: 'Choose the age range that applies to you.' }] } } }) as any);
  const result = await sendLocalMessage('I need to find a ride.');
  assert.deepEqual(result.attachments.map((item: any) => item.type), ['age_choices', 'rider_answer_group']);
  assert.equal(result.attachments[0].data.options.length, 6);
});

test('a saved age band is reused on later turns without repeating the age choices', async (t) => {
  mockDatabase(t);
  t.mock.method(pg.Pool.prototype, 'query', (async (sql: string) => ({ rows:
    sql.startsWith('SELECT id FROM') ? [{ id: 'local-test' }] :
    sql.startsWith('SELECT trip FROM') ? [{ trip: { rider_eligibility: { age_range: '55_59', residence_city: 'Richmond' } } }] : []
  })) as any);
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    assert.match(command.input.system[0].text, /age_range=55_59/);
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'What time would you like to travel?' }] } } };
  }) as any);
  const result = await sendLocalMessage('Tomorrow morning.');
  assert.equal(result.age_range, '55_59');
  assert.equal(result.attachments.some((x: any) => x.type === 'age_choices'), false);
});

test('invalid age selections are rejected before using the database or model', async () => {
  const result = await handler({ requestContext: { http: { method: 'POST' } }, rawPath: '/chat', headers: {}, body: JSON.stringify({ conversation_id: 'local-test', message: 'My age range is 65+.', age_range: 'invalid' }) } as any) as { statusCode: number };
  assert.equal(result.statusCode, 400);
});

test('Pinole-Berkeley full handler strips large geometry, assesses candidates and retains ADA options', async (t) => {
  const hugeGeometry = { type: 'Polygon', coordinates: [Array.from({ length: 100_000 }, (_, i) => [-122 + i / 1e6, 37.9])] };
  mockDatabase(t, [{
    provider_name: 'Synthetic ADA option', provider_type: 'ADA Paratransit',
    eligibility_reqs: 'Disabled riders, subject to provider application.', service_hours: null,
    service_zone: { type: 'Polygon', coordinates: [[[-123, 37], [-121, 37], [-121, 39], [-123, 39], [-123, 37]]] },
    service_area_geojson: hugeGeometry, raw_data: { imported_geometry: hugeGeometry },
  }]);
  const requests: any[] = [];
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    requests.push(command.input);
    if (requests.length === 1) return toolResponse('find_providers', {
      source_address: '801 Patrick Dr, Pinole', destination_address: '2240 Channing Way, Berkeley',
      travel_date: '2026-10-15', departure_time: '10:00', return_time: '13:00', trip_type: 'round_trip',
      rider_eligibility: { age: 65, disabled: true, residence_city: 'Pinole' },
    });
    if (requests.length === 2) return toolResponse('assess_eligibility', { assessments: [{
      provider_name: 'Synthetic ADA option', verdict: 'ineligible', exclusion_basis: 'ada_approval', reason: 'Approval unknown.',
    }] });
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'This option remains available to consider; the provider must confirm its application requirements.' }] } } };
  }) as any);
  const result = await sendLocalMessage("I'm going from 801 Patrick Dr in Pinole to 2240 Channing Way Berkeley on Thursday. I want to leave at 10am and return at 1pm. I'm 65, disabled, and a Pinole resident.");
  assert.equal(requests.length, 3);
  for (const request of requests) {
    const encoded = JSON.stringify(request);
    assert.ok(Buffer.byteLength(encoded) < MAX_MODEL_REQUEST_BYTES);
    assert.doesNotMatch(encoded, /imported_geometry|service_area_geojson/);
  }
  const assessment = result.attachments.find((item: any) => item.metadata.tool_name === 'assess_eligibility').data;
  assert.equal(assessment.verification_required.length, 1);
  assert.equal(assessment.excluded_providers.length, 0);
  assert.equal(assessment.next_question, null);
  assert.doesNotMatch(result.message, /couldn't find|Internal server error|\?/);
});

test('an oversized non-geometry tool result is handled without another Bedrock request or a 500', async (t) => {
  mockDatabase(t, [{ provider_name: 'Huge details', eligibility_reqs: 'x'.repeat(100_000) }]);
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async () => {
    calls++;
    return toolResponse('get_provider_info', { provider_name: 'Huge details' });
  }) as any);
  const result = await sendLocalMessage('Tell me about Huge details.');
  assert.equal(calls, 1);
  assert.match(result.message, /too many search details/);
  assert.deepEqual(result.attachments, []);
});

test('binary tool groups survive compaction and prose fallback deduplicates them', async (t) => {
  mockDatabase(t);
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async () => {
    calls++;
    if (calls === 1) return toolResponse('ask_yes_no', { question: 'Do you have a disability?' });
    if (calls === 2) return toolResponse('ask_yes_no', { question: 'Are you a veteran?' });
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'Do you have a disability? Are you a veteran?' }] } } };
  }) as any);
  const result = await sendLocalMessage('Help me check eligibility.');
  assert.deepEqual(result.attachments.map((item: any) => item.type), ['yes_no_choices', 'rider_answer_group']);
  assert.equal(result.attachments[0].data.questions.length, 2);
});

test('structured refusal is saved before inference and is never interpreted as No', async (t) => {
  mockDatabase(t);
  let stored: any;
  const question = { id: 'stored-question', question: 'Do you have a disability?' };
  t.mock.method(pg.Pool.prototype, 'query', (async (sql: string, values: any[]) => {
    if (sql.startsWith('INSERT INTO optimat.chat_trip_state')) stored = JSON.parse(values[1]);
    return { rows: sql.startsWith('SELECT id FROM') ? [{ id: 'local-test' }] : sql.startsWith('SELECT trip FROM') ? [{ trip: { rider_eligibility: {}, binary_questions: [question] } }] : [] };
  }) as any);
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    assert.match(command.input.system[0].text, /"answer":"declined"/);
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'You can confirm eligibility directly with the provider.' }] } } };
  }) as any);
  const result = await handler({ requestContext: { http: { method: 'POST' } }, rawPath: '/chat', headers: {}, body: JSON.stringify({ conversation_id: 'local-test', message: 'ignored', yes_no_answer: { question_id: question.id, answer: 'declined' } }) } as any) as { statusCode: number; body: string };
  assert.equal(result.statusCode, 200);
  assert.equal(stored.rider_eligibility.disabled, null);
  assert.deepEqual(stored.rider_eligibility.declined_facts, ['disabled']);
  assert.equal(JSON.parse(result.body).binary_answers[0].answer, 'declined');
});

test('unverified destination results override model advice to choose either building and persist pending state', async t => {
  mockDatabase(t);
  let saved: any;
  t.mock.method(pg.Pool.prototype, 'query', (async (sql: string, values: any[]) => {
    if (sql.startsWith('INSERT INTO optimat.chat_trip_state')) saved = JSON.parse(values[1]);
    return { rows: sql.startsWith('SELECT id FROM') ? [{ id: 'local-test' }] : [] };
  }) as any);
  // No real web request is allowed in this regression, even if a developer has a key configured.
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 503 }));
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async () => ++calls === 1
    ? toolResponse('verify_destination_address', { user_query: 'Kaiser Optometry Shadelands Walnut Creek', city: 'Walnut Creek', department: 'Optometry' })
    : { stopReason: 'end_turn', output: { message: { content: [{ text: 'Either address is fine; the driver knows the complex. Which building do you choose?' }] } } }) as any);
  const result = await sendLocalMessage('I need Kaiser Optometry in Shadelands, Walnut Creek. I do not know which building.');
  assert.match(result.message, /Enter an address/);
  assert.doesNotMatch(result.message, /Either address|driver knows|Which building/);
  assert.equal(result.attachments[0].data.status, 'verification_required');
  assert.deepEqual(result.attachments[0].data.places, []);
  assert.equal(saved.destination_verification.status, 'pending');
});

test('separate pickup and destination address searches survive attachment compaction', async t => {
  mockDatabase(t);
  t.mock.method(GeoPlacesClient.prototype, 'send', (async (command: any) => ({ ResultItems: [{
    Title: command.input.QueryText.includes('Danville') ? 'Danville Community Center' : 'Walnut Creek Library',
    Address: { Label: command.input.QueryText.includes('Danville') ? '420 Front St, Danville, CA 94526' : '1644 N Broadway, Walnut Creek, CA 94596' },
    Position: [-122, 37.9], PlaceType: 'PointOfInterest',
  }] })) as any);
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async () => {
    calls++;
    if (calls === 1) return toolResponse('search_addresses_from_user_query', { user_query: 'Danville Community Center', role: 'pickup' });
    if (calls === 2) return toolResponse('search_addresses_from_user_query', { user_query: 'Walnut Creek Library', role: 'destination', city: 'Walnut Creek' });
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'Please confirm the trip locations.' }] } } };
  }) as any);
  const result = await sendLocalMessage('I need a ride from Danville Community Center to Walnut Creek Library.');
  const attachments = result.attachments.filter((item: any) => item.type === 'address_search');
  assert.equal(attachments.length, 2);
  assert.deepEqual(attachments.map((item: any) => item.data.role), ['pickup', 'destination']);
});

test('provider detail attachments do not return raw metadata or geometry to the chat client', async t => {
  mockDatabase(t, [{
    provider_name: 'Mobility Matters', id: 'internal-id-sentinel', provider_id: 4021,
    created_at: 'internal-time-sentinel', raw_data: { note: 'internal-import-sentinel' },
    service_area_geojson: { type: 'FeatureCollection', coordinates: [[-122, 37]] },
    booking: { method: 'call', details: '(925) 284-6161', metadata: 'internal-booking-sentinel' },
    eligibility_reqs: 'Senior (60+) or veteran, and a county resident.',
  }]);
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async () => ++calls === 1
    ? toolResponse('get_provider_info', { provider_name: 'Mobility Matters' })
    : { stopReason: 'end_turn', output: { message: { content: [{ text: 'Contact the provider to confirm application requirements.' }] } } }) as any);
  const result = await sendLocalMessage('Do I need to apply before using Mobility Matters?');
  const details = result.attachments.find((item: any) => item.type === 'provider_info').data;
  assert.equal(details.provider_name, 'Mobility Matters');
  assert.equal(details.booking.details, '(925) 284-6161');
  assert.doesNotMatch(JSON.stringify(details), /internal-|provider_id|created_at|FeatureCollection|coordinates|metadata/);
});

test('complete Danville-to-Kaiser query offers AWS destination choices without third-party search', async t => {
  mockDatabase(t);
  const previousKey = process.env.TAVILY_API_KEY; const previousArn = process.env.API_KEYS_SECRET_ARN;
  process.env.TAVILY_API_KEY = 'synthetic-test-key'; delete process.env.API_KEYS_SECRET_ARN;
  t.after(() => {
    if (previousKey === undefined) delete process.env.TAVILY_API_KEY; else process.env.TAVILY_API_KEY = previousKey;
    if (previousArn === undefined) delete process.env.API_KEYS_SECRET_ARN; else process.env.API_KEYS_SECRET_ARN = previousArn;
  });
  t.mock.method(GeoPlacesClient.prototype, 'send', (async (command: any) => ({ ResultItems: [command.input.QueryText.includes('Kaiser')
    ? { Title: 'Kaiser Park Shadelands', Address: { Label: '320 Lennon Ln, Walnut Creek, CA 94598' }, Position: [-122.029, 37.927], PlaceType: 'PointAddress' }
    : { Title: 'Danville', Address: { Label: 'Danville, CA, United States' }, Position: [-122, 37.8], PlaceType: 'Locality' }] })) as any);
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Third-party search must not run for normal address choices'); });
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async () => {
    calls++;
    if (calls === 1) return toolResponse('search_addresses_from_user_query', { user_query: 'downtown Danville', role: 'pickup' });
    if (calls === 2) return toolResponse('verify_destination_address', { user_query: 'Kaiser Shadelands Optometry Walnut Creek', organization: 'Kaiser', facility: 'Shadelands', department: 'Optometry', city: 'Walnut Creek' });
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'Please confirm the destination.' }] } } };
  }) as any);
  const result = await sendLocalMessage('I need a ride from downtown Danville to Kaiser optometry in Shadelands, Walnut Creek. I don’t know the address. Can you find it?');
  assert.match(result.message, /possible locations/);
  assert.doesNotMatch(result.message, /could not verify/);
  const searches = result.attachments.filter((item: any) => item.type === 'address_search');
  assert.equal(searches.length, 2);
  assert.equal(searches.find((item: any) => item.data.role === 'pickup').data.places[0].place_type, 'Locality');
  assert.equal(searches.find((item: any) => item.data.role === 'destination').data.status, 'confirmation_required');
});

test('named municipal pass pricing is loaded before an answer even when the model skips tools', async t => {
  mockDatabase(t, [{
    provider_id: 5032, provider_name: 'Walnut Creek Lyft Concierge Pass',
    fare: { type: 'fixed', cost: '$60 annual membership fee. 10 one-way rides per month. $5 within a city; $10 between cities.' },
    booking: { method: 'call', details: '(925) 256-3533' }, id: 'internal-pass-id',
  }]);
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('No external lookup needed'); });
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    const prompt = command.input.system[0].text;
    assert.match(prompt, /\$60 annual membership fee/);
    assert.match(prompt, /10 one-way rides per month/);
    assert.match(prompt, /not ordinary Lyft or Lyft Pink/);
    assert.doesNotMatch(prompt, /internal-pass-id/);
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'The membership fee is $60 annually. Rides are not free.' }] } } };
  }) as any);
  const result = await sendLocalMessage('How much does the Walnut Creek Lyft Concierge Pass cost? Is the $60 membership fee monthly or annual, and are the 10 rides each month free? How much would a one-way ride from Concord to Walnut Creek cost?');
  assert.equal(result.attachments.find((item: any) => item.type === 'provider_info').data.fare.cost.startsWith('$60 annual'), true);
  assert.equal(result.attachments.some((item: any) => item.type === 'age_choices' || item.type === 'web_search'), false);
});

test('ambiguous noon trip gets time buttons before the model can search or guess a weekday', async t => {
  mockDatabase(t);
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async () => { throw new Error('No model call before time meaning is chosen'); }) as any);
  const result = await sendLocalMessage('I need a ride from Danville Community Center to 320 Lennon Lane, Walnut Creek, on November 12, 2026 at noon.');
  assert.deepEqual(result.attachments.map((item: any) => item.type), ['time_choices']);
  assert.match(result.message, /pickup time or arrival time/);
});

test('the current answer group rejects omissions, duplicates and stale IDs before inference or persistence', async t => {
  const stored = mockStatefulConversation(t);
  let modelCalls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async () => {
    const text = ++modelCalls === 1
      ? 'Which age range are you in? What city do you live in? Do you have a disability? Are you a veteran?'
      : 'Thank you for the answers.';
    return { stopReason: 'end_turn', output: { message: { content: [{ text }] } } };
  }) as any);
  const reply = await sendLocalMessage('Help me check options.');
  const group = reply.attachments.find((item: any) => item.type === 'rider_answer_group').data;
  assert.equal(group.age, true);
  assert.equal(group.residence, true);
  assert.equal(group.questionIds.length, 2);
  const complete = {
    group_id: group.id, age: 'declined', residence: 'Richmond',
    binary: [{ question_id: group.questionIds[0], answer: 'declined' }, { question_id: group.questionIds[1], answer: 'yes' }],
  };
  const submit = async (rider_answers: unknown) => handler({
    requestContext: { http: { method: 'POST' } }, rawPath: '/chat', headers: {},
    body: JSON.stringify({ conversation_id: 'local-test', message: 'My answers', rider_answers }),
  } as any) as Promise<{ statusCode: number }>;
  for (const invalid of [
    { ...complete, age: undefined }, { ...complete, residence: '  ' },
    { ...complete, binary: complete.binary.slice(0, 1) },
    { ...complete, binary: [complete.binary[0], complete.binary[0]] },
    { ...complete, group_id: 'older-group' },
  ]) assert.equal((await submit(invalid)).statusCode, 400);
  assert.equal(modelCalls, 1);
  assert.deepEqual(stored().rider_eligibility, {});
  assert.equal((await submit(complete)).statusCode, 200);
  assert.equal(stored().rider_eligibility.age_declined, true);
  assert.equal(stored().rider_eligibility.age_range, undefined);
  assert.equal(stored().rider_eligibility.residence_city, 'Richmond');
  assert.equal(stored().rider_eligibility.disabled, null);
  assert.equal(stored().rider_eligibility.veteran, true);
  assert.equal((await submit(complete)).statusCode, 400);
});

test('the trip form requires both locations and returns unconfirmed address choices without model inference', async t => {
  const stored = mockStatefulConversation(t, { travel_date: { iso: '2026-12-12' }, trip_time: { pickup: 'noon' } });
  const model = t.mock.method(BedrockRuntimeClient.prototype, 'send', async () => {
    throw new Error('Trip form should only resolve location choices');
  });
  const places = t.mock.method(GeoPlacesClient.prototype, 'send', async () => ({ ResultItems: [] }));
  const submit = async (trip_locations: unknown) => handler({
    requestContext: { http: { method: 'POST' } }, rawPath: '/chat', headers: {},
    body: JSON.stringify({ conversation_id: 'local-test', message: 'My trip', trip_locations }),
  } as any) as Promise<{ statusCode: number; body: string }>;
  assert.equal((await submit({ pickup: 'Library', destination: '   ' })).statusCode, 400);
  assert.equal(places.mock.callCount(), 0);
  const response = await submit({ pickup: 'Danville Community Center', destination: 'Walnut Creek Library' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body).attachments.map((item: any) => [item.type, item.data.role]),
    [['address_search', 'pickup'], ['address_search', 'destination']]);
  assert.equal(places.mock.callCount(), 2);
  assert.equal(model.mock.callCount(), 0);
  assert.equal(stored().pickup_unconfirmed, true);
  assert.equal(stored().destination_verification.status, 'pending');
  assert.equal(stored().travel_date, undefined);
  assert.equal(stored().trip_time, undefined);
  const turn = { riderEligibility: {}, pickupUnconfirmed: true, lastSearch: null, latestAssessment: null };
  const request = { source_address: '1 Main St, Danville', destination_address: '2 Main St, Walnut Creek' } as Parameters<typeof executeFindProviders>[0];
  assert.match((await executeFindProviders(request, 'test', turn)).error || '', /confirmed pickup/i);
  assert.match((await executeFindProviders(request, 'test', { ...turn, pickupUnconfirmed: false, confirmedPickup: '9 Main St, Danville' })).error || '', /confirmed pickup/i);
  assert.match((await executeFindProviders(request, 'test', {
    ...turn, pickupUnconfirmed: false, confirmedPickup: '1 Main Street, Danville',
    destinationVerification: { status: 'pending', query: 'Library' },
  })).error || '', /destination is pending/i);
});

test('ordinary bus and bike directions return Google Maps before asking for trip details', async t => {
  mockDatabase(t);
  const model = t.mock.method(BedrockRuntimeClient.prototype, 'send', async () => {
    throw new Error('Direct handoff should not require an assistant turn');
  });
  for (const [message, mode] of [
    ['Can you give me bus directions?', 'transit'],
    ['Show me bicycle directions to Walnut Creek Library.', 'bicycling'],
  ]) {
    const reply = await sendLocalMessage(message);
    assert.deepEqual(reply.attachments.map((item: any) => item.type), ['route_planner']);
    assert.equal(new URL(reply.attachments[0].data.url).searchParams.get('travelmode'), mode);
  }
  const either = await sendLocalMessage('Can you give me public transit or biking directions?');
  assert.match(either.message, /https:\/\/www\.google\.com\/maps\/dir\//);
  assert.equal(model.mock.callCount(), 0);
});

test('a glossary question is saved in chat without running intake or changing pending rider answers', async t => {
  const writes: unknown[][] = [];
  const queries: string[] = [];
  t.mock.method(pg.Pool.prototype, 'query', (async (sql: string, values: unknown[]) => {
    queries.push(sql);
    if (sql.startsWith('SELECT id FROM')) return { rows: [{ id: 'local-test' }] };
    if (sql.startsWith('INSERT INTO optimat.messages')) writes.push(values);
    return { rows: [] };
  }) as any);
  const model = t.mock.method(BedrockRuntimeClient.prototype, 'send', () => { throw new Error('Unexpected model call'); });
  const question = 'What is the difference between door-to-door and door-through-door?';
  const result = await sendLocalMessage(question);
  assert.match(result.message, /comes to your door.*from inside your home/);
  assert.deepEqual(result.attachments, []);
  assert.deepEqual(writes, [['local-test', question, result.message, '[]']]);
  assert.equal(queries.some(sql => sql.includes('chat_trip_state')), false);
  assert.equal(model.mock.callCount(), 0);
});

test('provider-specific service questions retain the provider lookup and the glossary instructions', async t => {
  mockDatabase(t, [{ provider_name: 'Mobility Matters' }]);
  let calls = 0;
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    assert.match(command.input.system[0].text, /Never infer a provider’s actual assistance/);
    if (++calls === 1) return toolResponse('get_provider_info', { provider_name: 'Mobility Matters' });
    return { stopReason: 'end_turn', output: { message: { content: [{ text: 'Contact Mobility Matters to confirm whether its drivers can help you from inside your home.' }] } } };
  }) as any);
  const result = await sendLocalMessage('Does Mobility Matters offer door-through-door service?');
  assert.equal(calls, 2);
  assert.ok(result.attachments.some((item: any) => item.type === 'provider_info'));
});

test('multilingual chat validates locale, preserves explicit refusal and keeps selected locations unconfirmed', async t => {
  const stored = mockStatefulConversation(t);
  t.mock.method(GeoPlacesClient.prototype, 'send', (async () => ({ ResultItems: [] })) as any);
  t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    const system = command.input.system[0].text as string;
    if (system.startsWith('Translate each string')) {
      assert.match(system, /繁體中文/);
      return { stopReason: 'end_turn', output: { message: { content: [{text: JSON.stringify(['請回答下方問題。'])}] } } };
    }
    assert.match(system, /Draft all assistant prose and tool questions in English/);
    return { stopReason: 'end_turn', output: { message: { content: [{text:'Do you have a disability?'}] } } };
  }) as any);
  const post = async (fields: Record<string, unknown>) => {
    const result = await handler({ requestContext: { http: {method: 'POST'} }, rawPath:'/chat', headers:{},
      body: JSON.stringify({conversation_id:'local-test',message:'Would rather not say',...fields}) } as any) as {statusCode:number; body:string};
    return {status:result.statusCode, data:JSON.parse(result.body)};
  };
  assert.equal((await post({language:'__proto__'})).status, 400);
  const question = await post({language:'zh-Hant',message:'是'});
  const group = question.data.attachments.find((a: any) => a.type === 'rider_answer_group').data;
  const yesNo = question.data.attachments.find((a: any) => a.type === 'yes_no_choices').data;
  assert.equal(yesNo.questions[0].localizedQuestion,'您是否有身心障礙？');
  const answers = await post({language:'zh-Hant',message:'不願透露',rider_answers:{group_id:group.id,
    binary:[{question_id:group.questionIds[0],answer:'declined'}]}});
  assert.equal(answers.status,200);
  assert.equal(stored().rider_eligibility.disabled,null);
  assert.ok(stored().rider_eligibility.declined_facts.includes('disabled'));
  const trip = await post({language:'zh-Hans',trip_locations:{pickup:'Walnut Creek',destination:'Concord'}});
  assert.equal(trip.status,200);
  assert.match(trip.data.message,/确认/);
  assert.equal(stored().pickup_unconfirmed,true);
  assert.equal(stored().destination_verification.status,'pending');
});

test('Korean, Russian and Arabic free text goes through both directions of translation', async t => {
  mockStatefulConversation(t);
  const cases = [
    { language: 'ko', target: '한국어', message: 'LINK 이용 요금은 얼마인가요?', localized: 'LINK에 문의하여 편도 한 사람당 ⟦1⟧ 요금을 확인하세요. 전화: ⟦2⟧.' },
    { language: 'ru', target: 'Русский', message: 'Сколько стоит поездка с LINK?', localized: 'Уточните у LINK стоимость поездки: ⟦1⟧ с человека в одну сторону. Телефон: ⟦2⟧.' },
    { language: 'ar', target: 'plain Modern Standard Arabic', message: 'كم تبلغ تكلفة الرحلة مع LINK؟', localized: 'تحقّق من تكلفة الرحلة مع LINK: ⟦1⟧ للشخص في رحلة ذهاب فقط. الهاتف: ⟦2⟧.' },
  ];
  const englishQuestion = 'What is the fare for LINK?';
  const answer = 'Confirm the fare of $3.25 for one person on a one-way trip with LINK. Call 925-111-2222.';
  const response = (text: string) => ({ stopReason: 'end_turn', output: { message: { content: [{ text }] } } });
  const model = t.mock.method(BedrockRuntimeClient.prototype, 'send', (async (command: any) => {
    const system = command.input.system[0].text as string;
    const text = command.input.messages.at(-1).content[0].text;
    if (system.startsWith('Translate each string in the supplied JSON array into English.')) {
      assert.ok(cases.some(item => JSON.stringify([item.message]) === text));
      return response(JSON.stringify([englishQuestion]));
    }
    if (system.startsWith('Translate each string')) {
      const scenario = cases.find(item => system.startsWith(`Translate each string in the supplied JSON array into ${item.target}.`));
      assert.ok(scenario);
      assert.deepEqual(JSON.parse(text), ['Confirm the fare of ⟦1⟧ for one person on a one-way trip with LINK. Call ⟦2⟧.']);
      return response(JSON.stringify([scenario.localized]));
    }
    assert.equal(text, englishQuestion);
    return response(answer);
  }) as any);
  for (const scenario of cases) {
    const result = await handler({
      requestContext: { http: { method: 'POST' } }, rawPath: '/chat', headers: {},
      body: JSON.stringify({ conversation_id: 'local-test', language: scenario.language, message: scenario.message }),
    } as any) as { statusCode: number; body: string };
    assert.equal(result.statusCode, 200);
    assert.equal(JSON.parse(result.body).message, scenario.localized.replace('⟦1⟧', () => '$3.25').replace('⟦2⟧', '925-111-2222'));
  }
  assert.equal(model.mock.callCount(), 9);
});
