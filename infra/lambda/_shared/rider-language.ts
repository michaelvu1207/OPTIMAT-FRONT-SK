import es from './locales/es.json';
import simplified from './locales/zh-Hans.json';
import traditional from './locales/zh-Hant.json';
import vi from './locales/vi.json';
import tl from './locales/tl.json';
import fa from './locales/fa.json';

export const languages = {
  en: 'English', es: 'Español', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文',
  vi: 'Tiếng Việt', tl: 'Tagalog', fa: 'فارسی',
} as const;

export type RiderLanguage = keyof typeof languages;
const catalogs: Record<Exclude<RiderLanguage, 'en'>, Record<string, string>> = {
  es, 'zh-Hans': simplified, 'zh-Hant': traditional, vi, tl, fa,
};

export function isRiderLanguage(value: unknown): value is RiderLanguage {
  return typeof value === 'string' && Object.hasOwn(languages, value);
}

export function riderText(language: RiderLanguage, english: string): string {
  if (language === 'en') return english;
  const catalog = catalogs[language];
  return Object.hasOwn(catalog, english) ? catalog[english] : english;
}
