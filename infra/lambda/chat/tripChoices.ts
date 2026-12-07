import { knownTripTime, type TripTimeContext } from './trip-time.js';

// Local choices and route-planner links require no external API calls.
export function clarifyTripTime(input: unknown, turn?: TripTimeContext) {
  const time = (input as { time?: unknown })?.time;
  if (typeof time !== 'string' || !time.trim() || time.length > 80) return { success: false, error: 'Provide the rider’s stated time (up to 80 characters).' };
  const value = time.trim();
  const meaning = turn ? knownTripTime(turn, value) : null;
  if (meaning) return { success: true, data: { known: true, time: value, meaning, message: `The rider already clarified this as ${meaning} time. Reuse it without asking again. Arrival time is not pickup time; do not invent a pickup buffer.` } };
  if (turn?.tripTime) turn.tripTime.pending = value;
  return { success: true, data: { question: `What does ${value} mean for your trip?`, options: [
    { label: 'Pickup time', message: `${value} is my requested pickup time.` },
    { label: 'Arrival time', message: `I need to arrive by ${value}. This is not my pickup time.` },
  ] } };
}
export function routePlanner(input: unknown) {
  const args = input as { mode?: unknown; origin?: unknown; destination?: unknown };
  if (!args || !['transit', 'bicycling'].includes(String(args.mode))) return { success: false, error: 'Choose transit or bicycling.' };
  const params = new URLSearchParams({ api: '1', travelmode: String(args.mode) });
  for (const key of ['origin', 'destination'] as const) {
    const value = args[key];
    if (value !== undefined && (typeof value !== 'string' || value.length > 300)) return { success: false, error: 'Locations must be text of up to 300 characters.' };
    if (typeof value === 'string' && value.trim()) params.set(key, value.trim());
  }
  return { success: true, data: { mode: args.mode, url: `https://www.google.com/maps/dir/?${params}` } };
}

// Use the direct handoff only for clear requests for ordinary route directions.
export function directionsHandoffMode(message: string): 'transit' | 'bicycling' | 'either' | undefined {
  if (/\b(?:accessible|accessibility|wheelchairs?|paratransit|eligib\w*|disabilit\w*|seniors?|older adults?|providers?|fares?|cost|free|discounts?|low.floors?|door.to.door|bike racks?|bikes? on|also|instead of)\b/i.test(message)) return;
  const transit = /\b(?:public transit|transit|bus(?:es)?|trains?|BART)\b/i.test(message);
  const biking = /\b(?:bik(?:e|es|ing)|bicycl(?:e|es|ing)|cycling)\b/i.test(message);
  if (!transit && !biking) return;
  const explicitRequest = /^(?:(?:please|hi|hello)[, ]+|(?:can|could|would) you\s+)?(?:(?:show|give|send) me|find|provide|need|want|i need|i want|help me find|help me plan)\b[^.!?\n]{0,80}\b(?:directions?|routes?)\b/i;
  const howToTravel = /^how (?:do|can|should) i (?:get|go|travel|take|ride|bike|cycle)\b/i;
  if (!explicitRequest.test(message.trim()) && !howToTravel.test(message.trim())) return;
  return transit && biking ? 'either' : transit ? 'transit' : 'bicycling';
}

// Recognize the common explicit trip-request form without interpreting dates,
// provider hours or route-only questions as a rider's requested time.
export function ambiguousTripTime(message: string): string | null {
  if (!/\b(?:need|want|looking for|find)\b[^.!?\n]{0,80}\b(?:ride|transportation)\b/i.test(message) || /\b(?:bicycle|cycling|bike|bus|train) directions\b/i.test(message)) return null;
  const match = /\bat\s+(noon|midnight|\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?))\b/i.exec(message);
  if (!match) return null;
  if (/\b(?:pick(?:ed)?\s*up|pickup|depart(?:ure|ing)?|leave|arriv(?:e|al|ing)|appointment)\b/i.test(message)) return null;
  return match[1].trim();
}
