import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { uiIds } from "./test-ids.ts";
import { graphiteCopy, languages } from "./graphite-copy.ts";
import { graphite } from "./graphite.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("Graphite labels cover four languages and fall back to English", () => {
  assert.deepEqual(languages, ["en", "de", "uk", "ru"]);
  for (const language of languages) {
    const copy = graphiteCopy(language);
    assert.deepEqual(Object.keys(copy).sort(), Object.keys(graphiteCopy()).sort());
    assert.ok(Object.values(copy).every(value => value.trim()));
  }
  assert.equal(graphiteCopy("uk-UA").spent, "Витрачено");
  assert.equal(graphiteCopy("de_DE").saved, "Gespart");
  assert.equal(graphiteCopy("ru").details, "Детали");
  assert.equal(graphiteCopy("unknown"), graphiteCopy("en"));
});

test("Home and expense form automation IDs are unique and wired once in source", () => {
  const ids = [];
  for (const [area, path] of Object.entries({
    home: "../features/dashboard/dashboard-screen.tsx",
    expense: "../features/expenses/expenses-screen.tsx",
  })) {
    const source = read(path);
    for (const [key, id] of Object.entries(uiIds[area])) {
      assert.match(id, /^vf\.[a-z]+\.[a-z_]+$/);
      const prefix = area === "expense" && key === "account";
      const attr = prefix ? "testIDPrefix" : "testID";
      assert.equal(source.split(`${attr}={uiIds.${area}.${key}}`).length, 2, id);
      if (prefix) {
        const picker = read("../features/accounts/account-picker.tsx");
        for (const action of ["open", "clear", "close"]) {
          assert.equal(picker.split("${testIDPrefix}." + action + "`").length, 2);
          ids.push(id + "." + action);
        }
      } else ids.push(id);
    }
  }
  assert.equal(ids.length, new Set(ids).size);
  for (const id of ["vf.home.expenses", "vf.expense.amount", "vf.expense.submit"])
    assert.ok(ids.includes(id));
});

function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
    const v = parseInt(pair, 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
test("Graphite text contrast on both light backgrounds and minimum target size", () => {
  const c = graphite.color;
  for (const bg of [c.surface, c.canvas]) {
    for (const key of ["ink", "muted", "goal", "attention", "danger", "assistant", "outline"]) {
      const ratio = (luminance(bg) + 0.05) / (luminance(c[key]) + 0.05);
      assert.ok(ratio >= (key === "outline" ? 3 : 4.5), key);
    }
  }
  assert.ok(graphite.minTarget >= 48 && graphite.controlGap >= 8);
});
