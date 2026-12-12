import { query, queryOne, TABLES } from '../_shared/db.js';
import type { RiderEligibility, TurnContext } from './tools.js';
import type { DestinationState } from './destination.js';
import type { BinaryQuestion } from './yes-no.js';
import { getAgeRange } from './age.js';
import type { TravelDateState } from './travel-date.js';
import type { TripTimeState } from './trip-time.js';

type StoredTripState = {
  translated_destination?: string;
  travel_date?: TravelDateState;
  rider_eligibility?: RiderEligibility;
  binary_questions?: BinaryQuestion[];
  answer_group?: TurnContext['answerGroup'];
  pickup_unconfirmed?: boolean;
  confirmed_pickup?: string;
  destination_verification?: DestinationState;
  trip_time?: TripTimeState;
  [key: string]: unknown;
};

export async function loadTurnContext(conversationId: string): Promise<TurnContext> {
  try {
    const row = await queryOne<{ trip?: StoredTripState | string | null }>(
      `SELECT trip FROM ${TABLES.CHAT_TRIP_STATE} WHERE conversation_id = $1`,
      [conversationId],
    );
    let trip = row?.trip || {};
    if (typeof trip === 'string') {
      try { trip = JSON.parse(trip); } catch { trip = {}; }
    }
    return {
      riderEligibility: (trip as StoredTripState).rider_eligibility || {},
      translatedDestination: (trip as StoredTripState).translated_destination,
      answerGroup: (trip as StoredTripState).answer_group,
      pickupUnconfirmed: (trip as StoredTripState).pickup_unconfirmed,
      confirmedPickup: (trip as StoredTripState).confirmed_pickup,
      binaryQuestions: (trip as StoredTripState).binary_questions || [],
      destinationVerification: (trip as StoredTripState).destination_verification,
      travelDate: (trip as StoredTripState).travel_date,
      tripTime: (trip as StoredTripState).trip_time,
      lastSearch: null,
      latestAssessment: null,
    };
  } catch (error) {
    // State improves continuity but must not make the chat endpoint unavailable during a rollout
    // where the additive table has not landed yet.
    console.warn('Unable to load chat trip state', error);
    return { riderEligibility: {}, lastSearch: null, latestAssessment: null };
  }
}

export function buildRiderFactsBlock(rider: RiderEligibility): string {
  const facts: string[] = [];
  if (rider.age_declined) facts.push('age was declined; do not ask again');
  if (Number.isFinite(rider.age)) facts.push(`age=${rider.age}`);
  const range = getAgeRange(rider.age_range);
  if (range) facts.push(`age_range=${range.id} (${range.label}; minimum ${range.min}${range.max === null ? ', no upper limit' : `, maximum ${range.max}`}; exact age is unknown and must not be invented)`);
  if (typeof rider.disabled === 'boolean') facts.push(`disabled=${rider.disabled}`);
  if (typeof rider.ada_paratransit_eligible === 'boolean') {
    facts.push(`ada_paratransit_eligible=${rider.ada_paratransit_eligible}`);
  }
  if (typeof rider.veteran === 'boolean') facts.push(`veteran=${rider.veteran}`);
  if (rider.residence_city?.trim()) facts.push(`residence_city=${rider.residence_city.trim()}`);
  if (rider.declined) facts.push('declined_further_eligibility_questions=true');
  return facts.length > 0
    ? `Known rider facts from prior turns: ${facts.join(', ')}. Reuse them unless the rider corrects them.`
    : 'No rider eligibility facts are stored yet. Do not infer residence from a pickup address.';
}

export function buildCurrentTimeBlock(now = new Date()): string {
  const timeZone = 'America/Los_Angeles';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || '';
  const localDate = `${value('year')}-${value('month')}-${value('day')}`;
  const localTime = `${value('hour')}:${value('minute')} ${value('dayPeriod')} ${value('timeZoneName')}`;

  // Advance the Pacific calendar date, not the instant: adding 24 hours to now can
  // skip or repeat a local day when daylight saving time changes.
  const calendarDate = new Date(Date.UTC(Number(value('year')), Number(value('month')) - 1, Number(value('day'))));
  const dateFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });
  const today = `${localDate} (${dateFormatter.format(calendarDate)})`;
  calendarDate.setUTCDate(calendarDate.getUTCDate() + 1);
  const tomorrow = `${calendarDate.toISOString().slice(0, 10)} (${dateFormatter.format(calendarDate)})`;

  return [
    `Current local date and time: ${localDate} ${localTime} (${timeZone}).`,
    `Server-verified dates: today = ${today}; tomorrow = ${tomorrow}.`,
    'Resolve relative dates such as today, tomorrow, and next Monday from this date. Never use a model training date or an example date.',
  ].join('\n');
}

export async function saveTurnContext(conversationId: string, turn: TurnContext, requireSaved = false): Promise<void> {
  try {
    await query(
      `INSERT INTO ${TABLES.CHAT_TRIP_STATE} AS stored_state (conversation_id, trip, last_search, updated_at)
       VALUES ($1, $2::jsonb, $3::jsonb, NOW())
       ON CONFLICT (conversation_id) DO UPDATE SET
         trip = EXCLUDED.trip,
         last_search = COALESCE(EXCLUDED.last_search, stored_state.last_search),
         updated_at = NOW()`,
      [
        conversationId,
        JSON.stringify({ translated_destination: turn.translatedDestination, rider_eligibility: turn.riderEligibility,
          answer_group: turn.answerGroup, pickup_unconfirmed: turn.pickupUnconfirmed, confirmed_pickup: turn.confirmedPickup, ...(turn.travelDate ? { travel_date: turn.travelDate } : {}), ...(turn.binaryQuestions?.length ? { binary_questions: turn.binaryQuestions } : {}), ...(turn.destinationVerification ? { destination_verification: turn.destinationVerification } : {}), ...(turn.tripTime && (turn.tripTime.pending || turn.tripTime.pickup || turn.tripTime.arrival || turn.tripTime.return) ? { trip_time: turn.tripTime } : {}) }),
        turn.latestAssessment ? JSON.stringify(turn.latestAssessment) : null,
      ],
    );
  } catch (error) {
    if (requireSaved) throw error;
    console.warn('Unable to save chat trip state', error);
  }
}
