// Supported interface languages. English is the primary and the fallback.
// Language is independent of currency, account data and test identifiers.
export const supportedLocales = ["en", "de", "uk", "ru"] as const;
export type Locale = (typeof supportedLocales)[number];
export const defaultLocale: Locale = "en";

export const isLocale = (value: unknown): value is Locale =>
  typeof value === "string" && (supportedLocales as readonly string[]).includes(value);

// "uk-UA", "de_DE", " RU ", "en-US@calendar=x" -> "uk" | "de" | "ru" | "en".
// Unknown, empty or non-string input falls back to English. Never throws.
export function normalizeLocale(input: unknown): Locale {
  if (typeof input !== "string") {
    return defaultLocale;
  }

  const language = input.trim().toLowerCase().split(/[-_@.]/)[0];

  return isLocale(language) ? language : defaultLocale;
}

// First supported language in a device preference list (most preferred first),
// otherwise English. Region and script are ignored on purpose.
export function resolveLocale(preferences: readonly unknown[]): Locale {
  for (const preference of preferences) {
    if (typeof preference !== "string") {
      continue;
    }

    const language = preference.trim().toLowerCase().split(/[-_@.]/)[0];

    if (isLocale(language)) {
      return language;
    }
  }

  return defaultLocale;
}
