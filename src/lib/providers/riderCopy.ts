import { riderText, type RiderLanguage } from '../../../infra/lambda/_shared/rider-language';

// Provider records remain canonical. Apply only presentation copies from this reply
// and this locale. Links, contact targets, matching rules and maps use the originals.
export function providerText(language: RiderLanguage, provider: Record<string, unknown>, value: string): string {
  if (language === 'en' || !value) return value;
  const exact = riderText(language, value);
  if (exact !== value) return exact;
  const copy = provider.rider_copy as { language?: string; text?: Record<string, string> } | undefined;
  const notes = copy?.language === language && copy.text ? copy.text : {};
  if (Object.hasOwn(notes, value)) return notes[value];

  const duration = /^(?:(About|Up to|At least) )?(\d+(?:\s*[–-]\s*\d+)?)\s+(calendar days?|business days?|days?|weeks?|months?|hours?)$/i.exec(value);
  if (duration) return [duration[1] && riderText(language, duration[1]), duration[2], riderText(language, duration[3].toLowerCase())].filter(Boolean).join(' ');

  // The existing fare and booking formatters join labels and provider text.
  return value.split(/( · |\n|: )/).map(part => {
    if (part.startsWith('pay by ')) {
      const method = part.slice(7);
      return riderText(language, 'Pay by {method}').replace('{method}', () => Object.hasOwn(notes, method) ? notes[method] : method);
    }
    return Object.hasOwn(notes, part) ? notes[part] : riderText(language, part);
  }).join('');
}
