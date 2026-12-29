import type { Locale } from "./locales.ts";

// CLDR plural categories used by the supported languages (cldr.unicode.org plural
// rules). Counts in the app are whole numbers; any other count is "other".
export type PluralCategory = "one" | "few" | "many" | "other";

export function pluralCategory(locale: Locale, count: number): PluralCategory {
  if (!Number.isFinite(count) || !Number.isInteger(count)) {
    return "other";
  }

  const n = Math.abs(count);

  if (locale === "en" || locale === "de") {
    return n === 1 ? "one" : "other";
  }

  // uk and ru share the Slavic rule for integers.
  const mod10 = n % 10;
  const mod100 = n % 100;

  if (mod10 === 1 && mod100 !== 11) {
    return "one";
  }

  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return "few";
  }

  return "many";
}

// Forms a catalog entry must provide for each language.
export const requiredPluralForms: Record<Locale, readonly PluralCategory[]> = {
  en: ["one", "other"],
  de: ["one", "other"],
  uk: ["one", "few", "many", "other"],
  ru: ["one", "few", "many", "other"],
};
