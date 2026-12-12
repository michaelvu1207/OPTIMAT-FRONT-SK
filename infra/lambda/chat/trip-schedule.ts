import type { TripSchedulePrompt, TripScheduleSelection } from '../_shared/trip-schedule.js';
import { resolveTravelDate } from './travel-date.js';

// Run on the English response before localization. Only match questions about
// this trip, rather than dates and times mentioned in service information.
export function schedulePrompt(text: string, clarifyDate = false): TripSchedulePrompt | undefined {
  const questions = text.replace(/[*_]/g, '').match(/[^.!?\n]+\?/g) || [];
  let date = clarifyDate;
  const times = new Set<NonNullable<TripSchedulePrompt['time']>>();
  for (const question of questions) {
    if (/\b(?:what|which) (?:travel |trip )?(?:date|day)\b.{0,65}\b(?:travel|trip|ride|depart|pickup)\b|\bwhen (?:would you like|do you (?:want|need)) to travel\b/i.test(question)) date = true;
    if (/\b(?:what|which) return time\b|\bwhat time\b.{0,55}\b(?:return|head back)\b/i.test(question)) times.add('return');
    else if (/\b(?:what|which) (?:pickup|departure) time\b|\bwhat time\b.{0,55}\b(?:picked up|depart|leave)\b/i.test(question)) times.add('pickup');
    else if (/\b(?:what|which) (?:arrival|appointment) time\b|\bwhat time\b.{0,55}\barrive\b/i.test(question)) times.add('arrival');
    else if (/\bwhat (?:date and )?time (?:would you like|do you (?:want|need)) to travel\b/i.test(question)) times.add('either');
  }
  if (times.size > 1) return undefined;
  const [time] = times;
  return date || time ? { date, ...(time ? { time } : {}) } : undefined;
}

export function parseScheduleSelection(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const { date, time, time_kind: kind } = raw as Record<keyof TripScheduleSelection, unknown>;
  if (date === undefined && time === undefined) return undefined;
  if (date !== undefined && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date))) return undefined;
  const resolvedDate = date !== undefined ? resolveTravelDate(date) : undefined;
  if (resolvedDate?.error) return undefined;
  if (time === undefined) return kind === undefined ? { date: resolvedDate, clockMessage: undefined } : undefined;
  if (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return undefined;
  if (kind !== 'pickup' && kind !== 'arrival' && kind !== 'return') return undefined;
  const clockMessage = {
    pickup: `My pickup time is ${time}.`,
    arrival: `I need to arrive by ${time}.`,
    return: `My return time is ${time}.`,
  }[kind];
  return {
    date: resolvedDate,
    clockMessage,
  };
}
