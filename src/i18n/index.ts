import * as Localization from 'expo-localization';
import i18n, { changeLanguage, use as useI18nPlugin } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { createMMKV } from 'react-native-mmkv';

import { deDE } from './de-DE';
import { enGB, type TranslationResources } from './en-GB';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: {
      translation: TranslationResources;
    };
  }
}

export type SupportedLocale = 'en-GB' | 'de-DE';
export type LanguagePreference = 'system' | SupportedLocale;

const PREF_KEY = 'language_preference';
const i18nStorage = createMMKV({ id: 'bude-i18n' });

export function detectSystemLocale(): SupportedLocale {
  const locales = Localization.getLocales();
  const primary = locales[0]?.languageCode?.toLowerCase();
  return primary === 'de' ? 'de-DE' : 'en-GB';
}

export function getLanguagePreference(): LanguagePreference {
  try {
    const raw = i18nStorage.getString(PREF_KEY);
    if (raw === 'en-GB' || raw === 'de-DE' || raw === 'system') {
      return raw;
    }
  } catch {
    // Ignore storage read errors in non-RN environments
  }
  return 'system';
}

export function resolveLocale(pref: LanguagePreference): SupportedLocale {
  return pref === 'system' ? detectSystemLocale() : pref;
}

export function getActiveLocale(): SupportedLocale {
  const lang = i18n.language;
  return lang === 'de-DE' ? 'de-DE' : 'en-GB';
}

export async function setLanguagePreference(pref: LanguagePreference): Promise<void> {
  try {
    i18nStorage.set(PREF_KEY, pref);
  } catch {
    // Ignore storage write errors
  }
  await changeLanguage(resolveLocale(pref));
}

export function initI18n(): void {
  if (i18n.isInitialized) return;
  const initialLocale = resolveLocale(getLanguagePreference());
  void useI18nPlugin(initReactI18next).init({
    resources: {
      'en-GB': { translation: enGB },
      'de-DE': { translation: deDE },
    },
    lng: initialLocale,
    fallbackLng: 'en-GB',
    interpolation: {
      escapeValue: false,
    },
  });
}

initI18n();

export default i18n;
