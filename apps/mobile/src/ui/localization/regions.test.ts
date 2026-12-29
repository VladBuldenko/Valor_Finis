// R-08: interface language, formatting region and currency are independent.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { formatDate, formatDecimal, formatMoney, formatMonthYear, formatPercent, MINUS } from "./format.ts";
import { supportedLocales } from "./locales.ts";
import {
  createFormattingContext, defaultRegionFor, formattingRegions, resolveFormattingRegion, toFormattingContext, type FormattingRegion,
} from "./regions.ts";

const NBSP = "\u00A0";
const icuMajor = Number(process.versions.icu?.split(".")[0] ?? 0);
// CLDR 48 writes U+0027 for de-CH grouping; older ICU writes U+2019.
const normalize = (text: string) => text.replace(/\u2019/g, "'");
const contextOf = (region: FormattingRegion) => createFormattingContext(region);

describe("formatting context", () => {
  it("separates language from region", () => {
    assert.deepEqual(createFormattingContext("de-CH"), { language: "de", region: "de-CH" });
    assert.deepEqual(createFormattingContext("en", "de-AT"), { language: "en", region: "de-AT" });
    assert.deepEqual(createFormattingContext("uk-UA", "en-US"), { language: "uk", region: "en-US" });
  });

  it("parses region tags and refuses unknown combinations", () => {
    for (const tag of ["de-CH", "de_ch", "DE-ch", "de-Latn-CH", "de-CH@currency=CHF", "de_CH.UTF-8"]) {
      assert.equal(resolveFormattingRegion(tag), "de-CH", tag);
    }

    for (const tag of ["de", "de-LU", "en-CH", "fr-FR", "", "CH", null, 5]) {
      assert.equal(resolveFormattingRegion(tag), null, String(tag));
    }
  });

  it("falls back to the language's default region, never to a neighbour", () => {
    assert.deepEqual(createFormattingContext("de-LU"), { language: "de", region: "de-DE" });
    assert.deepEqual(createFormattingContext("en", "en-IN"), { language: "en", region: "en-GB" });
    assert.deepEqual(createFormattingContext("fr-FR"), { language: "en", region: "en-GB" });
    assert.deepEqual(createFormattingContext("de-CH", "garbage"), { language: "de", region: "de-DE" });
  });

  it("a plain language keeps its previous default formatting", () => {
    for (const locale of supportedLocales) {
      assert.deepEqual(toFormattingContext(locale), { language: locale, region: defaultRegionFor[locale] });
      assert.equal(formatMoney("1234.50", "EUR", locale), formatMoney("1234.50", "EUR", contextOf(defaultRegionFor[locale])));
    }
  });
});

describe("regional numbers", () => {
  const expected: Record<FormattingRegion, { number: string; money: string; percent: string }> = {
    "en-US": { number: "1,234,567.5", money: `1,234,567.50${NBSP}EUR`, percent: "78.42%" },
    "en-GB": { number: "1,234,567.5", money: `1,234,567.50${NBSP}EUR`, percent: "78.42%" },
    "de-DE": { number: "1.234.567,5", money: `1.234.567,50${NBSP}EUR`, percent: `78,42${NBSP}%` },
    "de-AT": { number: `1${NBSP}234${NBSP}567,5`, money: `1.234.567,50${NBSP}EUR`, percent: `78,42${NBSP}%` },
    "de-CH": { number: "1'234'567.5", money: `1'234'567.50${NBSP}EUR`, percent: "78.42%" },
    "uk-UA": { number: `1${NBSP}234${NBSP}567,5`, money: `1${NBSP}234${NBSP}567,50${NBSP}EUR`, percent: "78,42%" },
    "ru-RU": { number: `1${NBSP}234${NBSP}567,5`, money: `1${NBSP}234${NBSP}567,50${NBSP}EUR`, percent: `78,42${NBSP}%` },
  };

  for (const region of formattingRegions) {
    it(`${region} formats numbers, money and percent`, () => {
      const context = contextOf(region);

      assert.equal(formatDecimal("1234567.5", context), expected[region].number);
      assert.equal(formatMoney("1234567.50", "EUR", context), expected[region].money);
      assert.equal(formatPercent("78.42", context), expected[region].percent);
    });

    it(`${region} preserves every digit and never changes the currency`, () => {
      const exact = "12345678901234567890.123456789";
      const context = contextOf(region);
      const money = formatMoney(`-${exact}`, "CHF", context) ?? "";

      assert.ok(money.startsWith(MINUS) && money.endsWith(`${NBSP}CHF`));
      assert.equal(money.replace(/\D/g, ""), exact.replace(".", ""));
    });

    it(`${region} matches Intl number and percent data`, { skip: icuMajor < 70 }, () => {
      const context = contextOf(region);
      const number = new Intl.NumberFormat(region, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const percent = new Intl.NumberFormat(region, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
      // Money grouping is CLDR's currencyGroup: compare the digits part only.
      const currency = new Intl.NumberFormat(region, { style: "currency", currency: "EUR", currencyDisplay: "code" });

      for (const sample of ["5.50", "1234.50", "1234567.89"]) {
        assert.equal(formatDecimal(sample, context), normalize(number.format(sample as unknown as number)), sample);

        const digits = normalize(currency.format(sample as unknown as number)).replace(/EUR/, "").trim();

        assert.equal(formatMoney(sample, "EUR", context)?.replace(`${NBSP}EUR`, ""), digits, sample);
      }

      assert.equal(formatPercent("78.42", context), normalize(percent.format(0.7842)));
    });

    it(`${region} matches Intl dates for every month`, { skip: icuMajor < 70 }, () => {
      const context = contextOf(region);
      const short = new Intl.DateTimeFormat(region, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
      const long = new Intl.DateTimeFormat(region, { month: "long", year: "numeric", timeZone: "UTC" });

      for (let month = 1; month <= 12; month += 1) {
        const iso = `2026-${String(month).padStart(2, "0")}-05`;
        const instant = new Date(Date.UTC(2026, month - 1, 5));

        assert.equal(formatDate(iso, context), short.format(instant), iso);
        assert.equal(formatMonthYear(iso, context), long.format(instant), iso);
      }
    });
  }
});

describe("dates across language and region", () => {
  it("uses the region only when it belongs to the language", () => {
    assert.equal(formatDate("2026-01-05", createFormattingContext("en", "en-US")), "Jan 5, 2026");
    assert.equal(formatDate("2026-01-05", createFormattingContext("de", "de-AT")), "5. Jän. 2026");
    // English interface, Austrian numbers: the date stays English.
    assert.equal(formatDate("2026-01-05", createFormattingContext("en", "de-AT")), "5 Jan 2026");
    assert.equal(formatDate("2026-01-05", createFormattingContext("uk", "en-US")), "5 січ. 2026 р.");
  });
});
