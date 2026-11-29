import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '../locales/en.json';
import fil from '../locales/fil.json';
import enDev from '../locales/development.en.json';
import filDev from '../locales/development.fil.json';

export const languages = Object.freeze({ en: 'English', fil: 'Filipino' });
export const languageKey = 'manito-health-language';

function savedLanguage() {
  try {
    const value = localStorage.getItem(languageKey);
    return Object.hasOwn(languages, value) ? value : 'en';
  } catch {
    return 'en';
  }
}

export function createAppI18n() {
  const i18n = createInstance();
  i18n.use(initReactI18next).init({
    resources: {
      en: { translation: import.meta.env.DEV ? { ...en, ...enDev } : en },
      fil: { translation: import.meta.env.DEV ? { ...fil, ...filDev } : fil },
    },
    lng: savedLanguage(),
    fallbackLng: 'en',
    supportedLngs: Object.keys(languages),
    interpolation: { escapeValue: false },
    initAsync: false,
  });
  return i18n;
}

export const appI18n = createAppI18n();
