import es from './locales/es.json';
import simplified from './locales/zh-Hans.json';
import traditional from './locales/zh-Hant.json';
import vi from './locales/vi.json';
import tl from './locales/tl.json';
import fa from './locales/fa.json';
import ko from './locales/ko.json';
import ru from './locales/ru.json';
import ar from './locales/ar.json';

export const languages = {
  en: 'English', es: 'Español', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文',
  vi: 'Tiếng Việt', tl: 'Tagalog', fa: 'فارسی',
  ko: '한국어', ru: 'Русский', ar: 'العربية',
} as const;

export type RiderLanguage = keyof typeof languages;
const catalogs: Record<Exclude<RiderLanguage, 'en'>, Record<string, string>> = {
  es, 'zh-Hans': simplified, 'zh-Hant': traditional, vi, tl, fa, ko, ru, ar,
};

export function riderDirection(language: RiderLanguage): 'rtl' | 'ltr' {
  return language === 'fa' || language === 'ar' ? 'rtl' : 'ltr';
}

export function isRiderLanguage(value: unknown): value is RiderLanguage {
  return typeof value === 'string' && Object.hasOwn(languages, value);
}

export function riderText(language: RiderLanguage, english: string): string {
  if (language === 'en') return english;
  const catalog = catalogs[language];
  return Object.hasOwn(catalog, english) ? catalog[english] : english;
}
