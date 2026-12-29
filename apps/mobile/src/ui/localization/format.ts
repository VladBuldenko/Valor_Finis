// Locale-aware presentation of DECIMAL STRINGS. Backend money, percentages and
// dates arrive as strings ("1234.50", "78.42", "2026-12-29"). They are formatted by
// string manipulation only: never through Number(), Math or Date arithmetic, so
// no digit is rounded, added, or shifted by a time zone. Neither language nor
// region changes the currency, the digits' value or the precision.
import type { Locale } from "./locales.ts";
import { defaultRegionFor, toFormattingContext, type FormatTarget, type FormattingRegion } from "./regions.ts";

const NBSP = "\u00A0";
export const MINUS = "\u2212"; // true minus everywhere (read as "minus" by screen readers)

type Symbols = {
  readonly group: string; // thousands separator of a plain number or percent
  readonly moneyGroup: string; // thousands separator of a money amount (CLDR currencyGroup)
  readonly decimal: string;
  readonly percentGap: string;
};

// CLDR symbols, checked against Intl in format.test.ts. de-AT groups money with
// "." but other numbers with a no-break space. de-CH groups with an apostrophe:
// CLDR 48 writes U+0027, older CLDR wrote U+2019; U+0027 is used.
const symbols: Readonly<Record<FormattingRegion, Symbols>> = {
  "en-US": { group: ",", moneyGroup: ",", decimal: ".", percentGap: "" },
  "en-GB": { group: ",", moneyGroup: ",", decimal: ".", percentGap: "" },
  "de-DE": { group: ".", moneyGroup: ".", decimal: ",", percentGap: NBSP },
  "de-AT": { group: NBSP, moneyGroup: ".", decimal: ",", percentGap: NBSP },
  "de-CH": { group: "'", moneyGroup: "'", decimal: ".", percentGap: "" },
  "uk-UA": { group: NBSP, moneyGroup: NBSP, decimal: ",", percentGap: "" },
  "ru-RU": { group: NBSP, moneyGroup: NBSP, decimal: ",", percentGap: NBSP },
};

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

export type ParsedDecimal = { readonly negative: boolean; readonly integer: string; readonly fraction: string };

// Accepts only plain decimal strings. Anything else (empty, "NaN", "1e3", "1,5",
// " 12", "+5", "--1") is rejected, so a malformed value can never print as 0.
export function parseDecimal(value: unknown): ParsedDecimal | null {
  if (typeof value !== "string") {
    return null;
  }

  const match = DECIMAL.exec(value);

  if (!match) {
    return null;
  }

  const [, sign, integer, fraction = ""] = match;
  const zero = /^0*$/.test(integer + fraction);

  // "-0.00" is a zero, not a negative amount.
  return { negative: sign === "-" && !zero, integer: integer.replace(/^0+(?=\d)/, ""), fraction };
}

function groupInteger(integer: string, group: string): string {
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, group);
}

function render(value: string, region: FormattingRegion, group: "group" | "moneyGroup"): string | null {
  const parsed = parseDecimal(value);

  if (!parsed) {
    return null;
  }

  const s = symbols[region];
  const body = groupInteger(parsed.integer, s[group]) + (parsed.fraction ? s.decimal + parsed.fraction : "");

  return (parsed.negative ? MINUS : "") + body;
}

// "1234567.8" -> "1,234,567.8" (en) | "1.234.567,8" (de) | "1 234 567,8" (uk, ru).
// Precision is preserved exactly: no padding, no rounding.
export function formatDecimal(value: string, target: FormatTarget): string | null {
  return render(value, toFormattingContext(target).region, "group");
}

const CURRENCY = /^[A-Z]{3}$/;

export const isCurrencyCode = (value: unknown): value is string => typeof value === "string" && CURRENCY.test(value);

// "1 234,50 EUR". The ISO code is kept, never a symbol, because the app is
// multi-currency and "$" or "kr" is ambiguous; the code follows the number in every
// region (a product choice, not the regional currency pattern). Returns null for an
// unusable amount or currency so the caller shows an explicit unavailable state.
export function formatMoney(amount: string, currency: string, target: FormatTarget): string | null {
  const number = render(amount, toFormattingContext(target).region, "moneyGroup");

  return number !== null && isCurrencyCode(currency) ? `${number}${NBSP}${currency}` : null;
}

// Backend percentage strings ("78.42") displayed exactly; never clamped here.
export function formatPercent(value: string, target: FormatTarget): string | null {
  const { region } = toFormattingContext(target);
  const number = render(value, region, "group");

  return number === null ? null : `${number}${symbols[region].percentGap}%`;
}

// ---- Dates (calendar dates, "YYYY-MM-DD") --------------------------------

type Months = { readonly short: readonly string[]; readonly long: readonly string[] };

const enLong = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const deShort = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."];
const deLong = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

const months: Readonly<Record<FormattingRegion, Months>> = {
  "en-GB": { short: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"], long: enLong },
  "en-US": { short: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], long: enLong },
  "de-DE": { short: deShort, long: deLong },
  "de-CH": { short: deShort, long: deLong },
  "de-AT": { short: ["Jän.", ...deShort.slice(1, 8), "Sep.", ...deShort.slice(9)], long: ["Jänner", ...deLong.slice(1)] },
  "uk-UA": {
    short: ["січ.", "лют.", "бер.", "квіт.", "трав.", "черв.", "лип.", "серп.", "вер.", "жовт.", "лист.", "груд."],
    long: ["січень", "лютий", "березень", "квітень", "травень", "червень", "липень", "серпень", "вересень", "жовтень", "листопад", "грудень"],
  },
  "ru-RU": {
    short: ["янв.", "февр.", "мар.", "апр.", "мая", "июн.", "июл.", "авг.", "сент.", "окт.", "нояб.", "дек."],
    long: ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"],
  },
};

// Suffix the language writes after a year in a full date ("2026 р.", "2026 г.").
const yearSuffix: Readonly<Record<Locale, string>> = { en: "", de: "", uk: " р.", ru: " г." };

// Dates contain words, so they follow the interface LANGUAGE. The region refines
// them (order, Austrian month names) only when it belongs to that language: an
// English interface with a German region keeps English dates.
function dateRegionOf(target: FormatTarget): { language: Locale; region: FormattingRegion } {
  const { language, region } = toFormattingContext(target);

  return { language, region: region.startsWith(`${language}-`) ? region : defaultRegionFor[language] };
}

export type CalendarDate = { readonly year: number; readonly month: number; readonly day: number };

// Validates a REAL calendar date (leap years included) without constructing a
// Date, so no time zone or DST rule can move the day.
export function parseCalendarDate(value: unknown): CalendarDate | null {
  if (typeof value !== "string") {
    return null;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    return null;
  }

  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  // Years 0001-9999, the range of the backend's `date` type (Python datetime.date):
  // there is no year zero.
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1] ? { year, month, day } : null;
}

// 2026-12-29 -> "29 Dec 2026" | "Dec 29, 2026" (en-US) | "29. Dez. 2026"
//              | "29 груд. 2026 р." | "29 дек. 2026 г."
export function formatDate(value: string, target: FormatTarget): string | null {
  const date = parseCalendarDate(value);

  if (!date) {
    return null;
  }

  const { language, region } = dateRegionOf(target);
  const month = months[region].short[date.month - 1];

  if (region === "en-US") {
    return `${month} ${date.day}, ${date.year}`;
  }

  return `${date.day}${language === "de" ? "." : ""} ${month} ${date.year}${yearSuffix[language]}`;
}

// 2026-12-29 -> "December 2026" | "Dezember 2026" | "грудень 2026 р." | "декабрь 2026 г."
export function formatMonthYear(value: string, target: FormatTarget): string | null {
  const date = parseCalendarDate(value);

  if (!date) {
    return null;
  }

  const { language, region } = dateRegionOf(target);

  return `${months[region].long[date.month - 1]} ${date.year}${yearSuffix[language]}`;
}
