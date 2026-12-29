// Three independent things, never derived from one another:
//   interface language  -> which words (localization/locales.ts, translator)
//   formatting region   -> separators, percent spacing, date order (this module)
//   account currency    -> comes with the amount from the backend; never changed here
//
// Automatic device detection, persisting a choice and a Settings screen are future
// work: a caller passes the region tag it has, or none.
import { normalizeLocale, type Locale } from "./locales.ts";

export const formattingRegions = ["en-US", "en-GB", "de-DE", "de-AT", "de-CH", "uk-UA", "ru-RU"] as const;
export type FormattingRegion = (typeof formattingRegions)[number];

export type FormattingContext = { readonly language: Locale; readonly region: FormattingRegion };

// A plain language is shorthand for that language's default region.
export type FormatTarget = Locale | FormattingContext;

export const defaultRegionFor: Readonly<Record<Locale, FormattingRegion>> = {
  en: "en-GB", // day-month-year, so a date cannot be misread
  de: "de-DE",
  uk: "uk-UA",
  ru: "ru-RU",
};

// "de-CH", "de_ch", "de-Latn-CH", "de-CH@currency=CHF" -> "de-CH". A tag without a
// region, or a language-region pair we have no data for, -> null.
export function resolveFormattingRegion(tag: unknown): FormattingRegion | null {
  if (typeof tag !== "string") {
    return null;
  }

  const [language, ...rest] = tag.trim().split("@")[0].split(".")[0].split(/[-_]/);
  const region = rest.find((part) => /^[A-Za-z]{2}$/.test(part));

  if (!region) {
    return null;
  }

  const candidate = `${language.toLowerCase()}-${region.toUpperCase()}`;

  return formattingRegions.find((supported) => supported === candidate) ?? null;
}

// Language from `languageTag`; region from `regionTag`, or from the language tag
// itself when no separate region is given. Unsupported or missing region -> the
// language's default region (never a guess at a neighbouring one).
export function createFormattingContext(languageTag: unknown, regionTag?: unknown): FormattingContext {
  const language = normalizeLocale(languageTag);
  const region = resolveFormattingRegion(regionTag === undefined ? languageTag : regionTag);

  return { language, region: region ?? defaultRegionFor[language] };
}

export function toFormattingContext(target: FormatTarget): FormattingContext {
  return typeof target === "string" ? { language: target, region: defaultRegionFor[target] } : target;
}
