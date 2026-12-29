// Locale formatting of decimal strings and calendar dates.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  formatDate, formatDecimal, formatMoney, formatMonthYear, formatPercent, isCurrencyCode, MINUS, parseCalendarDate, parseDecimal,
} from "./format.ts";
import { supportedLocales, type Locale } from "./locales.ts";

const NBSP = "\u00A0";
const icuMajor = Number(process.versions.icu?.split(".")[0] ?? 0);
const intlLocale: Record<Locale, string> = { en: "en-GB", de: "de", uk: "uk", ru: "ru" };

describe("formatDecimal", () => {
  it("groups and separates per language without touching precision", () => {
    assert.equal(formatDecimal("1234567.8", "en"), "1,234,567.8");
    assert.equal(formatDecimal("1234567.8", "de"), "1.234.567,8");
    assert.equal(formatDecimal("1234567.8", "uk"), `1${NBSP}234${NBSP}567,8`);
    assert.equal(formatDecimal("1234567.8", "ru"), `1${NBSP}234${NBSP}567,8`);
    assert.equal(formatDecimal("0.10", "en"), "0.10");
    assert.equal(formatDecimal("999", "de"), "999");
    assert.equal(formatDecimal("1000", "en"), "1,000");
  });

  it("preserves digits beyond float precision exactly", () => {
    assert.equal(formatDecimal("12345678901234567890.123456789", "en"), "12,345,678,901,234,567,890.123456789");
    assert.equal(formatDecimal("0.30000000000000004", "en"), "0.30000000000000004");
    assert.equal(formatDecimal("9007199254740993.01", "de"), "9.007.199.254.740.993,01");
  });

  it("uses a true minus sign and treats negative zero as zero", () => {
    assert.equal(formatDecimal("-45.00", "en"), `${MINUS}45.00`);
    assert.equal(formatDecimal("-1234.5", "ru"), `${MINUS}1${NBSP}234,5`);
    assert.equal(formatDecimal("-0.00", "en"), "0.00");
    assert.equal(formatDecimal("0.00", "en"), "0.00");
  });

  it("rejects anything that is not a plain decimal string (never prints it as 0)", () => {
    for (const bad of ["", " ", "NaN", "Infinity", "1e3", "1,5", " 12", "12 ", "+5", "--1", "1.", ".5", "1.2.3", "٣", "12abc"]) {
      assert.equal(formatDecimal(bad, "en"), null, JSON.stringify(bad));
    }

    assert.equal(parseDecimal(12 as unknown), null);
    assert.equal(parseDecimal(null), null);
    assert.equal(parseDecimal(undefined), null);
  });

  it("agrees with Intl.NumberFormat on representative values (CLDR oracle)", { skip: icuMajor < 70 }, () => {
    const samples = ["0.00", "5.50", "999.99", "1000.00", "1234.50", "12345.67", "1234567.89", "100000000.01"];

    for (const locale of supportedLocales) {
      const reference = new Intl.NumberFormat(intlLocale[locale], { minimumFractionDigits: 2, maximumFractionDigits: 2 });

      for (const sample of samples) {
        assert.equal(formatDecimal(sample, locale), reference.format(sample as unknown as number), `${locale} ${sample}`);
      }
    }
  });
});

describe("formatMoney", () => {
  it("always shows the ISO currency code and never converts", () => {
    for (const locale of supportedLocales) {
      assert.ok(formatMoney("1234.50", "EUR", locale)?.endsWith(`${NBSP}EUR`), locale);
      assert.ok(formatMoney("1234.50", "UAH", locale)?.endsWith(`${NBSP}UAH`), locale);
    }

    assert.equal(formatMoney("1234.50", "EUR", "de"), `1.234,50${NBSP}EUR`);
  });

  it("the numeric digits are identical across languages for the same amount and currency", () => {
    const digits = (text: string | null) => text?.replace(/\D/g, "");

    for (const locale of supportedLocales) {
      assert.equal(digits(formatMoney("1234.50", "EUR", locale)), "123450");
    }
  });

  it("rejects bad currency codes and amounts instead of guessing", () => {
    assert.equal(formatMoney("1.00", "eur", "en"), null);
    assert.equal(formatMoney("1.00", "EU", "en"), null);
    assert.equal(formatMoney("1.00", "", "en"), null);
    assert.equal(formatMoney("abc", "EUR", "en"), null);
    assert.equal(isCurrencyCode("EUR"), true);
    assert.equal(isCurrencyCode(undefined), false);
  });
});

describe("formatPercent", () => {
  it("displays the backend value exactly, including above 100", () => {
    assert.equal(formatPercent("78.42", "en"), "78.42%");
    assert.equal(formatPercent("78.42", "de"), `78,42${NBSP}%`);
    assert.equal(formatPercent("78.42", "uk"), "78,42%");
    assert.equal(formatPercent("78.42", "ru"), `78,42${NBSP}%`);
    assert.equal(formatPercent("142.5", "en"), "142.5%");
    assert.equal(formatPercent("0", "en"), "0%");
    assert.equal(formatPercent("x", "en"), null);
  });

  it("agrees with Intl percent patterns (CLDR oracle)", { skip: icuMajor < 70 }, () => {
    for (const locale of supportedLocales) {
      const reference = new Intl.NumberFormat(intlLocale[locale], { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });

      assert.equal(formatPercent("78.42", locale), reference.format(0.7842), locale);
    }
  });
});

describe("dates", () => {
  it("formats date-only values per language", () => {
    assert.equal(formatDate("2026-12-29", "en"), "29 Dec 2026");
    assert.equal(formatDate("2026-12-29", "de"), "29. Dez. 2026");
    assert.equal(formatDate("2026-12-29", "uk"), "29 груд. 2026 р.");
    assert.equal(formatDate("2026-12-29", "ru"), "29 дек. 2026 г.");
    assert.equal(formatMonthYear("2026-03-05", "en"), "March 2026");
    assert.equal(formatMonthYear("2026-03-05", "de"), "März 2026");
    assert.equal(formatMonthYear("2026-03-05", "uk"), "березень 2026 р.");
    assert.equal(formatMonthYear("2026-03-05", "ru"), "март 2026 г.");
  });

  it("validates real calendar dates, including leap years", () => {
    assert.ok(parseCalendarDate("2024-02-29"));
    assert.equal(parseCalendarDate("2026-02-29"), null);
    assert.equal(parseCalendarDate("2100-02-29"), null);
    assert.ok(parseCalendarDate("2000-02-29"));
    for (const bad of ["2026-13-01", "2026-00-10", "2026-04-31", "2026-1-1", "26-01-01", "2026/01/01", "2026-01-01T00:00:00Z", "", null]) {
      assert.equal(parseCalendarDate(bad), null, String(bad));
    }
  });

  // R-16: the backend's `date` is Python datetime.date, years 0001..9999.
  it("accepts exactly the backend's year range", () => {
    assert.equal(parseCalendarDate("0000-02-29"), null);
    assert.equal(parseCalendarDate("0000-01-01"), null);
    assert.deepEqual(parseCalendarDate("0001-01-01"), { year: 1, month: 1, day: 1 });
    assert.deepEqual(parseCalendarDate("9999-12-31"), { year: 9999, month: 12, day: 31 });
    assert.equal(parseCalendarDate("10000-01-01"), null);
    assert.ok(parseCalendarDate("2028-02-29"), "valid leap year");
    assert.equal(parseCalendarDate("2027-02-29"), null, "invalid leap year");
    assert.equal(parseCalendarDate("2027-13-01"), null, "invalid month");
    assert.equal(parseCalendarDate("2027-06-31"), null, "invalid day");
  });

  it("never shifts the day (no Date or time zone involved)", () => {
    for (const day of ["2026-01-01", "2026-12-31", "2026-03-29", "2026-10-25"]) {
      assert.equal(formatDate(day, "en")?.split(" ")[0], String(Number(day.slice(8))));
    }
  });

  it("agrees with Intl.DateTimeFormat for every month (CLDR oracle)", { skip: icuMajor < 70 }, () => {
    for (const locale of supportedLocales) {
      const reference = new Intl.DateTimeFormat(intlLocale[locale], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
      const longMonth = new Intl.DateTimeFormat(intlLocale[locale], { month: "long", year: "numeric", timeZone: "UTC" });

      for (let month = 1; month <= 12; month += 1) {
        const iso = `2026-${String(month).padStart(2, "0")}-15`;
        const instant = new Date(Date.UTC(2026, month - 1, 15));

        assert.equal(formatDate(iso, locale), reference.format(instant), `${locale} ${iso}`);
        assert.equal(formatMonthYear(iso, locale), longMonth.format(instant), `${locale} ${iso}`);
      }
    }
  });
});
