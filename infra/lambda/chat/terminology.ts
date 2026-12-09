import { guide } from '../_shared/rider-terminology.js';

function normalized(text: string): string {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/[-‐‑–—]/g, ' ')
    .replace(/[“”",()]/g, '').trim().replace(/\s+/g, ' ');
}

const entries = Object.values(guide);
const byName = new Map(entries.flatMap(entry =>
  [entry.label, ...entry.aliases].map(name => [normalized(name), entry] as const)));

function lookup(phrase: string) {
  return byName.get(phrase.replace(/^(?:a|an|the)\s+/, '').replace(/^'|'$/g, ''));
}

// Consume the entire question. A named provider, policy, personal fact or second
// request belongs in the normal grounded conversation, even if it mentions a term.
export function terminologyAnswer(message: string): string | undefined {
  const question = normalized(message).replace(/[?!.]+$/, '').trim();
  const comparison = question.match(/^(?:(?:what is|what's) the difference between |compare )(.+?) (?:and|with|vs\.?) (.+)$/);
  if (comparison) {
    const first = lookup(comparison[1]);
    const second = lookup(comparison[2]);
    if (first && second && first !== second) return first.definition + ' ' + second.definition;
    return;
  }

  const explicit = question.match(/^(?:what (?:does|do) (.+?) (?:mean|stand for)|(?:(?:can|could) you (?:please )?|please )?(?:define|explain) (.+)|(?:what is|what's) the (?:meaning|definition) of (.+))$/);
  if (explicit) return lookup(explicit[1] || explicit[2] || explicit[3])?.definition;

  const simple = question.match(/^(?:what is|what's|what are|who is|who's) (.+)$/);
  if (!simple) return;
  const entry = lookup(simple[1]);
  // "What's the fare?" or "What is the destination?" can refer to the current trip.
  if (!/^(?:a|an) /.test(simple[1]) && entry && contextualTerms.has(entry)) return;
  return entry?.definition;
}

const contextualTerms = new Set([guide.cost, guide.cancellation, guide.destination, guide.origin,
  guide.area, guide.adaArea, guide.referral, guide.transfer, guide.advance]);

export const terminologyPrompt = [
  'Use the OPTIMAT Terminology Guide below for all rider-facing replies. Each line lists the preferred wording, terms people may use, and its meaning. Respond in the language of the conversation. For a term question or comparison, explain it directly without trip intake or web search. Use conversation context for follow-ups such as “what does that mean?”.',
  'Use the guide’s wording when describing results. Explain curb-to-curb on first use and what door-to-door assistance includes. Always explain door-through-door when mentioned. Spell out personal care attendant (PCA) on first use and wheelchair-accessible vehicle every time. Prefer “cost for the ride” to “fare”. Address the person asking as “you”, including caregivers planning for someone else.',
  'Keep official provider names intact, using One Seat Ride for the One-Seat Regional Ride program. For city programs, use the city’s name when known. Use respectful language such as older adult, person with a disability, rider, and caregiver. Describe an OPTIMAT result as a referral or recommendation. The provider handles reservations.',
  'The guide defines terms only. Never infer a provider’s actual assistance, availability, coverage, eligibility, certification, cost, PCA policy or cancellation deadline from a definition. Use get_provider_info for questions about a specific program’s services or policies. Give a cancellation interval or eligibility end date only when recorded. Never ask whether someone is ADA paratransit certified. Describe eligibility categories as general definitions, and individual matches as preliminary.',
  ...entries.map(({ label, aliases, definition }) => [label, aliases.join(', '), definition].filter(Boolean).join(' | ')),
].join('\n');
