import { derived, writable } from 'svelte/store';
import { isRiderLanguage, riderText, type RiderLanguage } from '../../infra/lambda/_shared/rider-language';

const key = 'optimat-rider-language';
function initialLanguage(): RiderLanguage {
  try {
    const saved = localStorage.getItem(key);
    if (isRiderLanguage(saved)) return saved;
  } catch { /* Storage is optional. */ }
  return 'en';
}

export const riderLanguage = writable<RiderLanguage>(initialLanguage());
export const t = derived(riderLanguage, lang => (english: string) => riderText(lang, english));
export function selectLanguage(language: string) {
  if (!isRiderLanguage(language)) return;
  riderLanguage.set(language);
  try { localStorage.setItem(key, language); } catch { /* Keep this session's selection. */ }
}
