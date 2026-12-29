// Financial presentation: missing is never zero, currencies never merge, hidden
// amounts disclose nothing, language never changes values.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { supportedLocales } from "../localization/locales.ts";
import { createFormattingContext } from "../localization/regions.ts";
import { createTranslator } from "../localization/translate.ts";
import { EMPTY_VALUE, HIDDEN_VALUE, presentMoney } from "./money-presentation.ts";
import { presentProgress } from "./progress-presentation.ts";

const NBSP = "\u00A0";
const en = createTranslator("en");

describe("presentMoney", () => {
  it("shows a value with its own currency code and a sign classification", () => {
    const positive = presentMoney({ amount: "1234.50", currency: "EUR" }, en);

    assert.equal(positive.kind, "value");
    assert.equal(positive.text, `1,234.50${NBSP}EUR`);
    assert.equal(positive.sign, "positive");
    assert.equal(presentMoney({ amount: "0.00", currency: "EUR" }, en).sign, "zero");
    assert.equal(presentMoney({ amount: "-0.00", currency: "EUR" }, en).sign, "zero");
    assert.equal(presentMoney({ amount: "-12.30", currency: "USD" }, en).sign, "negative");
  });

  it("zero is a value; missing, unknown and malformed are NEVER displayed as zero", () => {
    assert.equal(presentMoney({ amount: "0.00", currency: "EUR" }, en).text, `0.00${NBSP}EUR`);

    for (const input of [
      { amount: null, currency: "EUR" },
      { amount: undefined, currency: "EUR" },
      { amount: "", currency: "EUR" },
      { amount: "abc", currency: "EUR" },
      { amount: "NaN", currency: "EUR" },
      { amount: "12.50", currency: null },
      { amount: "12.50", currency: "euro" },
    ]) {
      const result = presentMoney(input, en);

      assert.equal(result.text, EMPTY_VALUE, JSON.stringify(input));
      assert.notEqual(result.kind, "value");
      assert.equal(result.sign, undefined);
      assert.doesNotMatch(result.text, /\d/);
    }
  });

  it("distinguishes missing from unknown for assistive technology", () => {
    assert.equal(presentMoney({ amount: null, currency: "EUR" }, en).kind, "missing");
    assert.equal(presentMoney({ amount: null, currency: "EUR" }, en).accessibilityText, "No amount");
    assert.equal(presentMoney({ amount: "1.00", currency: "EUR", unavailable: true }, en).kind, "unknown");
    assert.equal(presentMoney({ amount: "x", currency: "EUR" }, en).accessibilityText, "Amount unavailable");
  });

  it("speaks the minus sign in the selected language", () => {
    const spoken = (locale: string) => presentMoney({ amount: "-45.00", currency: "EUR" }, createTranslator(locale)).accessibilityText;

    assert.match(spoken("en"), /^minus 45\.00/);
    assert.match(spoken("de"), /^minus 45,00/);
    assert.match(spoken("uk"), /^мінус 45,00/);
    assert.match(spoken("ru"), /^минус 45,00/);
  });

  it("hidden amounts disclose no digits anywhere, in any language", () => {
    for (const locale of supportedLocales) {
      const result = presentMoney({ amount: "98765.43", currency: "EUR", hidden: true }, createTranslator(locale));

      assert.equal(result.kind, "hidden");
      assert.equal(result.text, HIDDEN_VALUE);
      assert.equal(result.sign, undefined, "the sign of a hidden amount is private too");
      assert.doesNotMatch(JSON.stringify(result), /\d/, locale);
      assert.doesNotMatch(JSON.stringify(result), /EUR/, locale);
    }
  });

  it("hidden wins over unavailable and over values; it never logs", () => {
    const logged: unknown[] = [];
    const original = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };

    for (const method of Object.keys(original) as (keyof typeof original)[]) {
      console[method] = (...args: unknown[]) => void logged.push(args);
    }

    try {
      presentMoney({ amount: "1.00", currency: "EUR", hidden: true, unavailable: true }, en);
      presentMoney({ amount: "bad", currency: "EUR" }, en);
      presentMoney({ amount: "-1.00", currency: "EUR" }, en);
    } finally {
      Object.assign(console, original);
    }

    assert.deepEqual(logged, []);
    assert.equal(presentMoney({ amount: "1.00", currency: "EUR", hidden: true, unavailable: true }, en).kind, "hidden");
  });

  it("two currencies are presented separately and never merged or converted", () => {
    const eur = presentMoney({ amount: "100.00", currency: "EUR" }, en);
    const usd = presentMoney({ amount: "100.00", currency: "USD" }, en);

    assert.ok(eur.text.endsWith("EUR"));
    assert.ok(usd.text.endsWith("USD"));
    assert.notEqual(eur.text, usd.text);
  });

  it("changing language changes only separators, never digits, sign or currency", () => {
    const strip = (text: string) => text.replace(/[^\d−-]/g, "");

    const forms = supportedLocales.map((locale) => presentMoney({ amount: "-1234567.89", currency: "CHF" }, createTranslator(locale)));

    for (const form of forms) {
      assert.equal(strip(form.text), strip(forms[0].text));
      assert.ok(form.text.endsWith("CHF"));
      assert.equal(form.sign, "negative");
    }
  });

  it("keeps full decimal precision supplied by the backend", () => {
    assert.equal(presentMoney({ amount: "0.123456", currency: "EUR" }, en).text, `0.123456${NBSP}EUR`);
    assert.equal(presentMoney({ amount: "10", currency: "EUR" }, en).text, `10${NBSP}EUR`);
  });
});

describe("presentProgress", () => {
  it("displays the backend percentage exactly and paints a clamped bar", () => {
    const normal = presentProgress({ percent: "78.42", status: "normal" }, en);

    assert.equal(normal.text, "78.42%");
    assert.equal(normal.fillRatio, 0.7842);

    const exceeded = presentProgress({ percent: "142.50", status: "exceeded" }, en);

    assert.equal(exceeded.text, "142.50%");
    assert.equal(exceeded.fillRatio, 1);
    assert.match(exceeded.accessibilityText, /over budget/);
  });

  it("an exceeded budget is spoken in every language, not only coloured", () => {
    for (const locale of supportedLocales) {
      const result = presentProgress({ percent: "120", status: "exceeded" }, createTranslator(locale));

      assert.notEqual(result.accessibilityText, result.text, locale);
    }
  });

  it("missing or malformed progress is unavailable, never 0%", () => {
    for (const percent of [null, undefined, "", "n/a"]) {
      const result = presentProgress({ percent, status: "normal" }, en);

      assert.equal(result.text, EMPTY_VALUE);
      assert.equal(result.fillRatio, null);
    }

    assert.equal(presentProgress({ percent: "0", status: "normal" }, en).fillRatio, 0);
    assert.equal(presentProgress({ percent: "0", status: "normal" }, en).text, "0%");
    assert.equal(presentProgress({ percent: "-5", status: "normal" }, en).fillRatio, 0);
  });
});

// R-15
describe("presentProgress states in every language", () => {
  for (const locale of supportedLocales) {
    const translator = createTranslator(locale);
    const { t } = translator;

    it(`${locale}: missing, invalid, zero, complete, exceeded and exceeded without a number`, () => {
      for (const percent of [null, undefined, "", "12,5", "NaN"]) {
        const result = presentProgress({ percent, status: "normal" }, translator);

        assert.equal(result.text, EMPTY_VALUE);
        assert.equal(result.fillRatio, null);
        assert.equal(result.accessibilityText, t("finance.progressUnavailable"));
        assert.notEqual(result.accessibilityText, t("finance.unknown"), "it is not an amount");
        assert.equal(result.statusLabel, undefined);
      }

      assert.equal(presentProgress({ percent: "0", status: "normal" }, translator).fillRatio, 0);
      assert.equal(presentProgress({ percent: "100", status: "normal" }, translator).fillRatio, 1);
      // Whether something is exceeded is the caller's decision, never the number's.
      assert.equal(presentProgress({ percent: "150", status: "normal" }, translator).statusLabel, undefined);

      const exceeded = presentProgress({ percent: "142.50", status: "exceeded" }, translator);

      assert.equal(exceeded.statusLabel, t("widget.overBudget"));
      assert.equal(exceeded.accessibilityText, t("finance.over", { percent: exceeded.text }));

      const unknown = presentProgress({ percent: null, status: "exceeded" }, translator);

      assert.equal(unknown.status, "exceeded");
      assert.equal(unknown.text, EMPTY_VALUE);
      assert.equal(unknown.fillRatio, null);
      assert.equal(unknown.statusLabel, t("widget.overBudget"));
      assert.equal(unknown.accessibilityText, t("finance.progressOverUnknown"));
      assert.doesNotMatch(JSON.stringify(unknown), /\d/, "no number is invented");
    });
  }
});

// R-08: region changes separators only; language keeps the words.
describe("presenters with a formatting context", () => {
  it("formats with the region and speaks with the language", () => {
    const format = createFormattingContext("en", "de-CH");
    const money = presentMoney({ amount: "-1234.50", currency: "EUR" }, en, format);

    assert.equal(money.text, `\u22121'234.50${NBSP}EUR`);
    assert.equal(money.accessibilityText, `minus 1'234.50${NBSP}EUR`);
    assert.equal(presentMoney({ amount: "1.00", currency: "USD" }, en, createFormattingContext("de")).text, `1,00${NBSP}USD`);
    assert.equal(presentProgress({ percent: "7.5", status: "normal" }, en, createFormattingContext("en", "de-DE")).text, `7,5${NBSP}%`);
  });
});
