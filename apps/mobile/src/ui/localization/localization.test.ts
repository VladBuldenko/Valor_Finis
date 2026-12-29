// Localization architecture: locales, plural rules, catalogs, translator.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { defaultLocale, isLocale, normalizeLocale, resolveLocale, supportedLocales, type Locale } from "./locales.ts";
import { pluralCategory, requiredPluralForms } from "./plural.ts";
import { catalogs, createTranslator } from "./translate.ts";
import { validateCatalogs } from "./validate-catalogs.ts";
import { en } from "./messages/en.ts";
import type { MessageValue } from "./messages/types.ts";

describe("locale handling", () => {
  it("supports exactly en, de, uk, ru with English as the default", () => {
    assert.deepEqual([...supportedLocales], ["en", "de", "uk", "ru"]);
    assert.equal(defaultLocale, "en");
    assert.equal(isLocale("uk"), true);
    assert.equal(isLocale("ua"), false);
  });

  it("normalises regional, underscored and noisy tags; unknown falls back to English", () => {
    const cases: [unknown, Locale][] = [
      ["uk-UA", "uk"], ["de_DE", "de"], [" RU ", "ru"], ["en-US", "en"], ["de-CH", "de"],
      ["ru-RU@calendar=gregorian", "ru"], ["fr", "en"], ["", "en"], ["ua", "en"], [null, "en"], [undefined, "en"], [42, "en"],
    ];

    for (const [input, expected] of cases) {
      assert.equal(normalizeLocale(input), expected, String(input));
    }
  });

  it("resolves the first supported device preference", () => {
    assert.equal(resolveLocale(["fr-FR", "uk-UA", "en"]), "uk");
    assert.equal(resolveLocale(["pl", "es"]), "en");
    assert.equal(resolveLocale([]), "en");
    assert.equal(resolveLocale([null, 3, "de-AT"]), "de");
  });
});

describe("plural rules", () => {
  it("match Intl.PluralRules (CLDR) for every whole count 0..1500", () => {
    for (const locale of supportedLocales) {
      const reference = new Intl.PluralRules(locale);

      for (let count = 0; count <= 1500; count += 1) {
        assert.equal(pluralCategory(locale, count), reference.select(count), `${locale} ${count}`);
      }
    }
  });

  it("covers the Ukrainian and Russian edge cases explicitly", () => {
    for (const locale of ["uk", "ru"] as const) {
      const expected: Record<number, string> = { 0: "many", 1: "one", 2: "few", 4: "few", 5: "many", 11: "many", 12: "many", 14: "many", 21: "one", 22: "few", 25: "many", 101: "one", 111: "many", 112: "many" };

      for (const [count, category] of Object.entries(expected)) {
        assert.equal(pluralCategory(locale, Number(count)), category, `${locale} ${count}`);
      }
    }
  });

  it("treats non-integers and non-finite counts as 'other'", () => {
    for (const locale of supportedLocales) {
      assert.equal(pluralCategory(locale, 1.5), "other");
      assert.equal(pluralCategory(locale, Number.NaN), "other");
      assert.equal(pluralCategory(locale, Number.POSITIVE_INFINITY), "other");
    }
  });
});

describe("catalogs", () => {
  it("the shipped catalogs are complete and consistent", () => {
    assert.deepEqual(validateCatalogs(catalogs), []);
  });

  it("contains a meaningful foundation vocabulary", () => {
    assert.ok(Object.keys(en).length >= 45);
  });

  it("the validator detects every class of defect", () => {
    const base = structuredClone(catalogs) as Record<Locale, Record<string, MessageValue>>;
    const problems = (mutate: (c: Record<Locale, Record<string, MessageValue>>) => void): string => {
      const copy = structuredClone(base);

      mutate(copy);

      return validateCatalogs(copy).map((issue) => `${issue.locale}:${issue.key}:${issue.problem}`).join("|");
    };

    assert.match(problems((c) => delete c.de["action.save"]), /de:action.save:missing translation/);
    assert.match(problems((c) => (c.uk["action.save"] = "  ")), /uk:action.save:empty text/);
    assert.match(problems((c) => (c.ru["extra.key"] = "x")), /ru:extra.key:key not present/);
    assert.match(problems((c) => (c.de["widget.progressSummary"] = "{current}")), /de:widget.progressSummary:placeholders/);
    assert.match(problems((c) => (c.uk["count.accounts"] = { one: "{count}", other: "{count}" })), /missing plural form "few"/);
    assert.match(problems((c) => (c.ru["count.accounts"] = { one: "x", few: "{count}", many: "{count}", other: "{count}" })), /lacks \{count\}/);
    assert.match(problems((c) => (c.de["action.save"] = { one: "{count}", other: "{count}" })), /plain text vs plural/);
  });

  // R-09: a translated plural form must not drop data the English text shows.
  describe("placeholder contract across plural forms", () => {
    type Mutable = Record<Locale, Record<string, MessageValue>>;
    const forms = (locale: Locale, text: string) => Object.fromEntries(requiredPluralForms[locale].map((form) => [form, text]));
    const withName = (): Mutable => {
      const copy = structuredClone(catalogs) as Mutable;

      for (const locale of supportedLocales) {
        copy[locale]["count.accounts"] = forms(locale, "{count} x {name}") as MessageValue;
      }

      return copy;
    };

    it("accepts consistent forms, including a different word order", () => {
      const copy = withName();

      copy.de["count.accounts"] = { one: "{name}: {count} Konto", other: "{count} Konten ({name})" };
      assert.deepEqual(validateCatalogs(copy), []);
    });

    for (const locale of supportedLocales) {
      const last = requiredPluralForms[locale][0];
      const broken = (text: string) => {
        const copy = withName();

        copy[locale]["count.accounts"] = { ...(forms(locale, "{count} x {name}") as object), [last]: text } as MessageValue;

        return validateCatalogs(copy).filter((issue) => issue.locale === locale && issue.key === "count.accounts");
      };

      it(`${locale}: detects missing, unexpected and empty content in a plural form`, () => {
        assert.match(broken("{count} x").map((i) => i.problem).join(), /placeholders \{count\} differ from English \{count, name\}/);
        assert.match(broken("{count} x {name} {extra}").map((i) => i.problem).join(), /differ from English/);
        assert.match(broken("x {name}").map((i) => i.problem).join(), /lacks \{count\}/);
        assert.match(broken("  ").map((i) => i.problem).join(), /empty text/);
        assert.match(broken("").map((i) => i.problem).join(), /empty text/);
      });

      it(`${locale}: detects a missing and an unknown plural category`, () => {
        const copy = structuredClone(catalogs) as Mutable;
        const value = { ...(copy[locale]["count.accounts"] as Record<string, string>) };

        delete value[last];
        value.several = "{count}";
        copy[locale]["count.accounts"] = value as unknown as MessageValue;

        const problems = validateCatalogs(copy).filter((i) => i.locale === locale).map((i) => i.problem).join();

        assert.match(problems, new RegExp(`missing plural form "${last}"`));
        assert.match(problems, /unknown plural category/);
      });
    }

    it("reports English forms that disagree with each other", () => {
      const copy = withName();

      copy.en["count.accounts"] = { one: "{count} account", other: "{count} accounts for {name}" };
      assert.match(validateCatalogs(copy).filter((i) => i.locale === "en").map((i) => i.problem).join(), /plural form "one": placeholders/);
    });
  });

  it("every plural entry provides all forms its language needs", () => {
    for (const locale of supportedLocales) {
      for (const [key, value] of Object.entries(catalogs[locale])) {
        if (typeof value === "string") continue;

        for (const form of requiredPluralForms[locale]) {
          assert.ok(value[form], `${locale} ${key} lacks ${form}`);
        }
      }
    }
  });

  it("tab-bar labels stay short enough for long German and Slavic words", () => {
    for (const locale of supportedLocales) {
      for (const key of ["nav.home", "nav.activity", "nav.accounts", "nav.planning", "nav.insights", "nav.add"] as const) {
        const text = catalogs[locale][key] as string;

        assert.ok(text.length <= 14, `${locale} ${key}: "${text}" is ${text.length} characters`);
      }
    }
  });
});

describe("translator", () => {
  it("translates in all four languages, preserving the first-pass labels", () => {
    assert.equal(createTranslator("uk-UA").t("widget.spent"), "Витрачено");
    assert.equal(createTranslator("de_DE").t("widget.saved"), "Gespart");
    assert.equal(createTranslator("ru").t("widget.details"), "Детали");
    assert.equal(createTranslator("en").t("widget.remaining"), "Remaining");
    assert.equal(createTranslator("klingon").locale, "en");
  });

  it("interpolates typed parameters without re-interpolating values", () => {
    const { t } = createTranslator("de");

    assert.equal(t("widget.progressSummary", { current: "120,00 EUR", target: "500,00 EUR" }), "120,00 EUR von 500,00 EUR");
    assert.equal(createTranslator("en").t("widget.progressSummary", { current: "{target}", target: "9" }), "{target} of 9");
  });

  it("keeps an unprovided placeholder visible rather than crashing", () => {
    const loose = createTranslator("en").t as unknown as (key: string, params?: object) => string;

    assert.equal(loose("widget.progressSummary", { current: "1" }), "1 of {target}");
  });

  it("selects plural forms per language", () => {
    const counts = (locale: string, n: number) => createTranslator(locale).t("count.accounts", { count: n });

    assert.equal(counts("en", 1), "1 account");
    assert.equal(counts("en", 2), "2 accounts");
    assert.equal(counts("de", 1), "1 Konto");
    assert.equal(counts("de", 3), "3 Konten");
    assert.equal(counts("uk", 1), "1 рахунок");
    assert.equal(counts("uk", 3), "3 рахунки");
    assert.equal(counts("uk", 5), "5 рахунків");
    assert.equal(counts("uk", 11), "11 рахунків");
    assert.equal(counts("uk", 21), "21 рахунок");
    assert.equal(counts("ru", 2), "2 счёта");
    assert.equal(counts("ru", 12), "12 счетов");
    assert.equal(counts("ru", 22), "22 счёта");
    assert.equal(counts("ru", 0), "0 счетов");
  });

  it("falls back to English per key and reports the missing translation", () => {
    const reported: string[] = [];
    const partial = createTranslator("de", {
      catalogs: { en, de: { "action.save": "Speichern" } },
      onMissing: (key, locale) => reported.push(`${locale}:${key}`),
    });

    assert.equal(partial.t("action.save"), "Speichern");
    assert.equal(partial.t("action.cancel"), "Cancel");
    assert.equal(partial.t("count.accounts", { count: 2 }), "2 accounts");
    assert.deepEqual(reported, ["de:action.cancel", "de:count.accounts"]);
  });

  it("is type-safe about keys and parameters", () => {
    const { t } = createTranslator("en");

    // @ts-expect-error unknown key
    assert.equal(t("does.not.exist"), "does.not.exist");
    // @ts-expect-error missing required params
    assert.equal(typeof t("widget.progressSummary"), "string");
    // @ts-expect-error plural needs count
    assert.equal(typeof t("count.accounts"), "string");
  });

  it("changing language changes only wording, never injected values", () => {
    const money = "1\u00A0234,50\u00A0EUR";

    for (const locale of supportedLocales) {
      assert.ok(createTranslator(locale).t("widget.progressSummary", { current: money, target: money }).includes(money), locale);
    }
  });
});
