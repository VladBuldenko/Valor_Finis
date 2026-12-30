import { defaultLocale, normalizeLocale, type Locale } from "./locales.ts";
import { de } from "./messages/de.ts";
import type { Catalog, MessageKey } from "./messages/catalog.ts";
import { en } from "./messages/en.ts";
import { ru } from "./messages/ru.ts";
import type { MessageValue, PluralForms } from "./messages/types.ts";
import { uk } from "./messages/uk.ts";
import { pluralCategory } from "./plural.ts";

export type { MessageKey } from "./messages/catalog.ts";

export const catalogs: Readonly<Record<Locale, Catalog>> = { en, de, uk, ru };

// {placeholder} names found in a template literal type, as a union.
type ParamNames<S extends string> = S extends `${string}{${infer P}}${infer Rest}` ? P | ParamNames<Rest> : never;
type TextOf<V> = V extends string ? V : V extends PluralForms ? V[keyof V] & string : never;
type ParamsOf<K extends MessageKey> = ParamNames<TextOf<(typeof en)[K]>>;
export type ParamValues<K extends MessageKey> = { readonly [P in ParamsOf<K>]: string | number };
type ArgsFor<K extends MessageKey> = [ParamsOf<K>] extends [never] ? [params?: undefined] : [params: ParamValues<K>];

export type MissingReporter = (key: string, locale: Locale) => void;

export type Translator = {
  readonly locale: Locale;
  t<K extends MessageKey>(key: K, ...args: ArgsFor<K>): string;
};

export type TranslatorOptions = {
  // Test/override hook: replaces the shipped catalogs (partial catalogs allowed to
  // prove the English fallback).
  readonly catalogs?: Partial<Record<Locale, Partial<Record<MessageKey, MessageValue>>>>;
  // Called when a key is absent in the active language and English is used.
  readonly onMissing?: MissingReporter;
};

// Single pass: a parameter VALUE containing "{x}" is never interpolated again.
function interpolate(template: string, params: Readonly<Record<string, string | number>> | undefined): string {
  return template.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (placeholder, name: string) => {
    const value = params?.[name];

    return value === undefined ? placeholder : String(value);
  });
}

function pickForm(value: MessageValue, locale: Locale, params: Readonly<Record<string, string | number>> | undefined): string {
  if (typeof value === "string") {
    return value;
  }

  const count = Number(params?.count);
  const category = pluralCategory(locale, count);

  return value[category] ?? value.other;
}

type Messages = Partial<Record<string, MessageValue>>;

// The one lookup rule (active language, then English, then the key itself) with
// plural selection and interpolation. Any catalog set uses it; createTranslator()
// binds it to the app's catalogs.
export function createLookup(
  source: Partial<Record<Locale, Messages>>,
  localeInput: unknown,
  options: { readonly lastResort?: Messages; readonly onMissing?: (key: string, locale: Locale) => void } = {},
): (key: string, params?: Readonly<Record<string, string | number>>) => string {
  const locale = normalizeLocale(localeInput);
  const active = source[locale];
  const fallback = source[defaultLocale] ?? options.lastResort;

  return (key, params) => {
    let value = active?.[key];
    let formLocale = locale;

    if (value === undefined) {
      options.onMissing?.(key, locale);
      value = fallback?.[key] ?? options.lastResort?.[key];
      formLocale = defaultLocale;
    }

    if (value === undefined) {
      // A key that exists in no catalog (untyped caller): never crash the UI and
      // never invent text; the key itself is visible, so the defect is obvious.
      return key;
    }

    return interpolate(pickForm(value, formLocale, params), params);
  };
}

export function createTranslator(localeInput?: unknown, options: TranslatorOptions = {}): Translator {
  const locale = normalizeLocale(localeInput);
  const lookup = createLookup(options.catalogs ?? catalogs, locale, {
    lastResort: en,
    onMissing: options.onMissing as ((key: string, locale: Locale) => void) | undefined,
  });

  return {
    locale,
    t(key, ...args) {
      return lookup(key, args[0] as Readonly<Record<string, string | number>> | undefined);
    },
  };
}
