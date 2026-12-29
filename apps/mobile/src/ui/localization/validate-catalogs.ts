import { defaultLocale, supportedLocales, type Locale } from "./locales.ts";
import type { MessageValue } from "./messages/types.ts";
import { requiredPluralForms } from "./plural.ts";

export type CatalogIssue = { readonly locale: Locale; readonly key: string; readonly problem: string };

type AnyCatalog = Readonly<Record<string, MessageValue>>;

const placeholdersOf = (text: string): string[] =>
  [...text.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)].map((match) => match[1]).sort();


const pluralCategories = ["one", "few", "many", "other"];

const uniquePlaceholders = (text: string): string => [...new Set(placeholdersOf(text))].sort().join(", ");

// Completeness and consistency of the catalogs against the English source:
// missing/extra keys, empty text, plural forms, and the placeholder CONTRACT: every
// text of a key (every plural form, in every language) uses exactly the placeholders
// of the English text (of the English "other" form for a plural). Word order and the
// number of plural forms may differ by language; the data shown may not.
// Pure and dependency-free so tests and tools/ui can share it.
export function validateCatalogs(catalogs: Readonly<Record<Locale, AnyCatalog>>): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  const source = catalogs[defaultLocale];
  const report = (locale: Locale, key: string, problem: string) => issues.push({ locale, key, problem });

  for (const locale of supportedLocales) {
    const catalog = catalogs[locale];

    for (const key of Object.keys(source)) {
      const value = catalog[key];

      if (value === undefined) {
        report(locale, key, "missing translation");
        continue;
      }

      const sourceValue = source[key];

      if (typeof value !== typeof sourceValue) {
        report(locale, key, "plain text vs plural form mismatch with English");
        continue;
      }

      const expected = uniquePlaceholders(typeof sourceValue === "string" ? sourceValue : (sourceValue.other ?? ""));

      if (typeof value !== "string") {
        for (const form of requiredPluralForms[locale]) {
          if (value[form] === undefined) {
            report(locale, key, `missing plural form "${form}"`);
          }
        }

        if (Object.keys(value).some((form) => !pluralCategories.includes(form))) {
          report(locale, key, "unknown plural category");
        }
      }

      const forms: [string, string][] = typeof value === "string" ? [["", value]] : Object.entries(value);

      for (const [form, text] of forms) {
        const where = form ? `plural form "${form}": ` : "";

        if (text.trim() === "") {
          report(locale, key, `${where}empty text`);
          continue;
        }

        if (form && !placeholdersOf(text).includes("count")) {
          report(locale, key, `plural form "${form}" lacks {count}`);
        }

        const actual = uniquePlaceholders(text);

        if (actual !== expected) {
          report(locale, key, `${where}placeholders {${actual}} differ from English {${expected}}`);
        }
      }
    }

    for (const key of Object.keys(catalog)) {
      if (!(key in source)) {
        report(locale, key, "key not present in the English source catalog");
      }
    }
  }

  return issues;
}
