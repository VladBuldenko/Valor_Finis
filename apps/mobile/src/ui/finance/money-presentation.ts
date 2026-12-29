// Presentation of backend monetary values. This module FORMATS and LABELS; it never
// calculates. Rules enforced here (and tested):
//  - a missing or malformed amount is never shown as zero;
//  - an amount is always shown with its own currency code, never converted or merged;
//  - hidden amounts expose no digits in text, accessibility text or diagnostics;
//  - language, formatting region and account currency are independent inputs.
import { formatMoney, isCurrencyCode, MINUS, parseDecimal } from "../localization/format.ts";
import type { FormatTarget } from "../localization/regions.ts";
import type { Translator } from "../localization/translate.ts";

export type MoneyKind = "value" | "missing" | "unknown" | "hidden";
export type MoneySign = "positive" | "negative" | "zero";

export type MoneyPresentation = {
  readonly kind: MoneyKind;
  // What is painted.
  readonly text: string;
  // What a screen reader speaks (localized; spells out the minus sign).
  readonly accessibilityText: string;
  // Present only for kind "value". Colour is chosen by the caller from `sign` and
  // the flow (income / expense / exceeded); a negative number is NOT automatically red.
  readonly sign?: MoneySign;
};

export type MoneyInput = {
  // Backend decimal string, or null/undefined when the field is absent.
  readonly amount: string | null | undefined;
  readonly currency: string | null | undefined;
  // Privacy mode: show a mask, speak "hidden". Never include digits.
  readonly hidden?: boolean;
  // "The backend says this cannot be determined" (for example incomplete data),
  // distinct from a field that was simply not provided.
  readonly unavailable?: boolean;
};

export const EMPTY_VALUE = "—";
export const HIDDEN_VALUE = "••••";

// `format` defaults to the translator's language; pass a FormattingContext to use
// another region's separators. The words always come from the translator.
export function presentMoney(input: MoneyInput, translator: Translator, format: FormatTarget = translator.locale): MoneyPresentation {
  const { t } = translator;

  if (input.hidden) {
    return { kind: "hidden", text: HIDDEN_VALUE, accessibilityText: t("finance.hidden") };
  }

  if (input.unavailable) {
    return { kind: "unknown", text: EMPTY_VALUE, accessibilityText: t("finance.unknown") };
  }

  if (input.amount === null || input.amount === undefined) {
    return { kind: "missing", text: EMPTY_VALUE, accessibilityText: t("finance.missing") };
  }

  const parsed = parseDecimal(input.amount);
  const text = isCurrencyCode(input.currency) ? formatMoney(input.amount, input.currency, format) : null;

  if (!parsed || text === null) {
    // Present but unusable: say so; never fall back to "0.00".
    return { kind: "unknown", text: EMPTY_VALUE, accessibilityText: t("finance.unknown") };
  }

  const zero = /^0*$/.test(parsed.integer + parsed.fraction);
  const sign: MoneySign = zero ? "zero" : parsed.negative ? "negative" : "positive";

  return {
    kind: "value",
    text,
    accessibilityText: text.startsWith(MINUS) ? `${t("finance.minus")} ${text.slice(MINUS.length)}` : text,
    sign,
  };
}
