import { mentionsExcludedService } from '../_shared/provider-visibility.js';
import { riderProviderDetails } from './provider-details.js';

type Provider = {
  provider_name: string;
  fare?: { cost?: string; type?: string };
  booking?: { application?: { required?: boolean | null } };
  eligibility_reqs?: unknown;
  eligibility_requirement?: unknown;
};
type Attachment = { type: string; data: unknown };

function providerRecords(attachments: Attachment[]): Provider[] {
  const records = new Map<string, Provider>();
  for (const { type, data } of attachments) {
    let rows: unknown[];
    if (type === 'provider_info') rows = Array.isArray(data) ? data : [data];
    else if (type === 'provider_search' && data && typeof data === 'object') {
      const results = data as { data?: unknown[]; verification_required?: unknown[] };
      rows = [...(Array.isArray(results.data) ? results.data : []),
        ...(Array.isArray(results.verification_required) ? results.verification_required : [])];
    } else continue;
    for (const row of rows) {
      const provider = riderProviderDetails(row) as Provider | null;
      if (typeof provider?.provider_name === 'string') records.set(provider.provider_name, provider);
    }
  }
  return [...records.values()];
}

export function recordedFare(provider: Pick<Provider, 'fare'>): string {
  const cost = provider.fare?.cost;
  return typeof cost === 'string' && cost.trim() ? cost.trim() : provider.fare?.type === 'free' ? 'Free' : '';
}

function applicationRequired(provider: Provider): boolean {
  if (provider.booking?.application) return provider.booking.application.required === true;
  // Older records sometimes state the requirement directly in eligibility text.
  const text = provider.eligibility_reqs ?? provider.eligibility_requirement;
  if (typeof text !== 'string') return false;
  return text.split(/[.!?;\n]/).some(sentence =>
    !/\b(?:not|no|may|might|if|unless|optional)\b/i.test(sentence) &&
    /\b(?:riders? must apply|(?:an? )?application (?:is )?required|subject to (?:a |provider )?application|must (?:complete|submit) an application)\b/i.test(sentence));
}

export const fareQuestion = /\b(?:fare|fares|price|cost|fee|fees|how much|charge|free)\b/i;
const applicationQuestion = /\b(?:application|apply|enroll\w*|registration|register)\b/i;
const applicationSteps = /\b(?:applications?|applying|enroll\w*|register(?:ed)?|registration|intake|sign[- ]up)\b/i;
const applyInstruction = /\b(?:apply (?:for|online|before|first|by|with|through|at)|(?:must|please|to|you) apply|(?:submit|complete|fill (?:in|out)) (?:an? |the )?(?:\w+ )?form)\b/i;
const asksWhoCanRide = /\b(?:eligib\w*|qualif\w*|who (?:can|may|is)|can I (?:use|ride)|could .+ be an option)\b/i;
const unknownApplication = 'The record does not say whether an application is required.';
const noApplication = 'The record says no application is required.';

// Check the English draft before translating it. On a repeated failure use only
// recorded facts; a missing requirement never becomes a direction to apply.
export function checkProviderClaims(question: string, draft: string, attachments: Attachment[]) {
  if (mentionsExcludedService(draft)) {
    return {
      instructions: 'Omit Richmond Moves. It is outside the OPTIMAT directory. Only describe verified alternatives and do not infer that a service has stopped operating.',
      fallback: 'I can help you find other transportation options listed in OPTIMAT.',
    };
  }
  const records = providerRecords(attachments);
  if (!records.length) {
    if (!applyInstruction.test(draft)) return null;
    return { instructions: 'No provider record establishes an application requirement. Remove directions to apply and answer the original question using verified information.',
      fallback: 'Contact the provider to confirm eligibility and availability.' };
  }
  const asksPrice = fareQuestion.test(question);
  const asksApplication = applicationQuestion.test(question);
  const problems = new Set<string>();
  let owner = records.length === 1 ? records[0] : undefined;
  for (const line of draft.split('\n').filter(line => line.trim())) {
    const named = records.filter(p => line.toLowerCase().includes(p.provider_name.toLowerCase()));
    if (named.length) owner = named.length === 1 ? named[0] : undefined;
    let claims = line;
    if (asksApplication) {
      claims = claims.replace(unknownApplication, '');
      if (owner?.booking?.application?.required === false) claims = claims.replace(noApplication, '');
    }
    if ((applicationSteps.test(claims) || applyInstruction.test(claims)) && !(owner && applicationRequired(owner))) {
      problems.add('Remove unsupported application, enrollment and intake guidance.');
    }
    const cost = owner && recordedFare(owner).replace(/[.!]$/, '').toLowerCase();
    if (/\p{Sc}\s*\d/u.test(line) || (cost && asksPrice && line.toLowerCase().includes(cost))) {
      // Require a standalone quote. A substring match would accept "$3 per month"
      // when the record only says "$3", or an invented discount in the same line.
      let quote = line.replace(/[*_]/g, '').trim().replace(/^[-•]\s*/, '').toLowerCase();
      if (owner && quote.startsWith(owner.provider_name.toLowerCase())) {
        quote = quote.slice(owner.provider_name.length).replace(/^(?:['’]s)?\s*[-—:]?\s*/, '');
      }
      quote = quote.replace(/^(?:(?:the )?cost for (?:the|a) ride|(?:recorded )?(?:fare|cost|price))\s*(?:is\b|:)\s*/, '').replace(/[.!]$/, '');
      if (!cost || quote !== cost) {
        problems.add('Write each price on its own line: provider name — Cost for the ride: followed by the exact recorded cost. Omit other price claims.');
      }
    }
  }
  if (asksPrice && records.some(p => recordedFare(p) && !draft.toLowerCase().includes(recordedFare(p).replace(/\.$/, '').toLowerCase()))) {
    problems.add('Include each recorded fare being compared verbatim, with every amount, billing unit and qualifier.');
  }
  if (asksPrice && asksWhoCanRide.test(question) && records.some(p => p.eligibility_reqs || p.eligibility_requirement) &&
    !/\b(?:eligib\w*|qualif\w*|residents?|live in|years? (?:old|or older)|aged?)\b/i.test(draft)) {
    problems.add('Also answer who can ride using the recorded eligibility conditions and provider confirmation.');
  }
  if (!problems.size) return null;
  const fallback = records.map(p => {
    const lines = [p.provider_name];
    if (asksPrice || /\p{Sc}\s*\d/u.test(draft)) lines.push(recordedFare(p) ? 'Cost for the ride: ' + recordedFare(p) : 'Confirm the cost with the provider.');
    const eligibility = p.eligibility_reqs ?? p.eligibility_requirement;
    if (typeof eligibility === 'string' && eligibility.trim()) lines.push(eligibility.trim());
    if (asksApplication) lines.push(applicationRequired(p) ? 'An application is required.' :
      p.booking?.application?.required === false ? noApplication : unknownApplication);
    lines.push('The provider makes the final eligibility decision. Contact the provider to confirm availability.');
    return lines.join('\n\n');
  }).join('\n\n');
  return { instructions: [...problems, 'If specifically asked and unknown, say exactly: ' + unknownApplication,
    'For an explicitly negative record, say exactly: ' + noApplication].join(' '), fallback };
}
