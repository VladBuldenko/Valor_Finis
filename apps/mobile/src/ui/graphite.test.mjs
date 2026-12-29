import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { reservedUiIds, uiIds, uiScopes } from "./test-ids.ts";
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
          assert.equal(picker.split(`pickerTestId(testIDPrefix, "${action}")`).length, 2);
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

test("shared state components expand the Home summary scope exactly once", () => {
  const dashboard = read("../features/dashboard/dashboard-screen.tsx");
  assert.equal(dashboard.split("testIDScope={uiScopes.home.summary}").length, 2);
  const states = read("../components/query-states.tsx");
  for (const part of ["loading", "empty", "error", "retry"])
    assert.ok(states.includes(`scoped(testIDScope, "${part}")`), part);
  // Without a scope no id is set, so adopting the prop can never create duplicates.
  assert.ok(states.includes("scope ? scopeTestId(scope, part) : undefined"));
  assert.equal(uiScopes.home.summary, "vf.home.summary");
});

test("reserved ids stay unreferenced until their surface exists", () => {
  const files = (dir) => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap(entry => {
    const rel = dir + entry.name;
    return entry.isDirectory() ? files(rel + "/") : /\.(tsx?|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [rel] : [];
  });
  const sources = [...files("../features/"), ...files("../components/"), ...files("../../app/")].map(read).join("\n");
  assert.ok(!sources.includes("reservedUiIds"), "move an id into uiIds when its element is wired");
  for (const group of Object.values(reservedUiIds))
    for (const id of Object.values(group)) assert.ok(!sources.includes(`"${id}"`), id);
});

// Runtime finding: an accessible backdrop merged every row into one iOS element,
// so row ids could not be reached. Structure only; the behaviour was observed on a
// simulator for the account picker.
test("migrated option lists do not merge their rows into the backdrop", () => {
  for (const path of ["../features/accounts/account-picker.tsx", "../features/expenses/expenses-screen.tsx"]) {
    const source = read(path);
    for (const style of ["modalOverlay", "modalSheet"]) {
      assert.match(source, new RegExp(`accessible=\\{false\\}\\s+style=\\{styles\\.${style}\\}`), `${path} ${style}`);
    }
  }
});
