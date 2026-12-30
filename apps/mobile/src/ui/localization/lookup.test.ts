import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createLookup } from "./translate.ts";

const source = {
  en: { hello: "Hello {name}", only: "English only", items: { one: "{count} item", other: "{count} items" } },
  ru: { hello: "Привет, {name}", items: { one: "{count} штука", few: "{count} штуки", many: "{count} штук", other: "{count} штуки" } },
};

describe("createLookup", () => {
  it("uses the active language, its plural forms and the given parameters", () => {
    const t = createLookup(source, "ru-RU");

    assert.equal(t("hello", { name: "{x}" }), "Привет, {x}");
    assert.deepEqual([1, 2, 5, 21].map((count) => t("items", { count })), ["1 штука", "2 штуки", "5 штук", "21 штука"]);
  });

  it("falls back to English and reports it", () => {
    const missing: string[] = [];
    const t = createLookup(source, "ru", { onMissing: (key, locale) => missing.push(`${locale}:${key}`) });

    assert.equal(t("only"), "English only");
    assert.deepEqual(missing, ["ru:only"]);
  });

  it("returns the key for a word no catalog has", () => {
    assert.equal(createLookup(source, "de")("nothing.here"), "nothing.here");
  });
});
