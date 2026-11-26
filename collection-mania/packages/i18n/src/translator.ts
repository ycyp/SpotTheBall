import {
  DEFAULT_UI_LOCALE,
  SUPPORTED_LOCALES,
  type Locale,
  type Translation,
  type TranslationField
} from "@collection-mania/core";
import { enMessages } from "./messages/en.js";
import { jaMessages } from "./messages/ja.js";
import {
  zhHantMessages,
  type MessageDictionary,
  type MessageKey
} from "./messages/zh-Hant.js";

export const LOCALE_LABELS: Record<Locale, string> = {
  "zh-Hant": "繁體中文",
  ja: "日本語",
  en: "English"
};

const DICTIONARIES: Record<Locale, MessageDictionary> = {
  "zh-Hant": zhHantMessages,
  ja: jaMessages,
  en: enMessages
};

function interpolate(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, token: string) => {
    const replacement = params[token];
    return replacement !== undefined ? String(replacement) : match;
  });
}

/**
 * Looks up a UI message in the requested locale, falling back to zh-Hant
 * whenever a key is not yet translated (Spec v1.2 §6.4).
 */
export function t(
  locale: Locale,
  key: MessageKey,
  params?: Record<string, string | number>
): string {
  const dict = DICTIONARIES[locale] ?? zhHantMessages;
  const raw = dict[key] ?? zhHantMessages[key];
  return interpolate(raw, params);
}

export function createTranslator(locale: Locale = DEFAULT_UI_LOCALE) {
  return (key: MessageKey, params?: Record<string, string | number>): string =>
    t(locale, key, params);
}

export function isSupportedLocale(value: string): value is Locale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/**
 * Resolves a data-level translated field from the `translations` table (Spec v1.2 §6.4).
 * Never concatenates multiple languages into a single name/title column;
 * falls back to the original language baseText when no active translation matches.
 */
export function resolveTranslatedField(
  baseText: string,
  translations: readonly Translation[],
  field: TranslationField,
  locale: Locale
): string {
  const exact = translations.find(
    (item) =>
      !item.deletedAt && item.field === field && item.locale === locale
  );
  if (exact) {
    return exact.text;
  }
  return baseText;
}
