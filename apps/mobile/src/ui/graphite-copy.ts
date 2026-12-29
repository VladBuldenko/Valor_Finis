// COMPATIBILITY ADAPTER for the first Graphite pass. The strings now live in the
// localization catalogs (localization/messages/*); this keeps the old flat accessor
// working for existing callers and tests. New code uses createTranslator().
import { supportedLocales, type Locale } from "./localization/locales.ts";
import { createTranslator } from "./localization/translate.ts";

export const languages = supportedLocales;
export type Language = Locale;

type GraphiteCopy = {
  readonly details: string;
  readonly assistant: string;
  readonly more: string;
  readonly saved: string;
  readonly spent: string;
  readonly remaining: string;
  readonly overBudget: string;
};

const cache = new Map<Locale, Readonly<GraphiteCopy>>();

export function graphiteCopy(locale = "en"): Readonly<GraphiteCopy> {
  const { t, locale: resolved } = createTranslator(locale);
  const existing = cache.get(resolved);

  if (existing) {
    return existing;
  }

  const copy: Readonly<GraphiteCopy> = {
    details: t("widget.details"),
    assistant: t("widget.assistant"),
    more: t("widget.more"),
    saved: t("widget.saved"),
    spent: t("widget.spent"),
    remaining: t("widget.remaining"),
    overBudget: t("widget.overBudget"),
  };

  cache.set(resolved, copy);

  return copy;
}
