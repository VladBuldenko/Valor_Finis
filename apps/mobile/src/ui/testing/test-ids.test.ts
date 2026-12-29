// Stable, unique, data-free automation identifiers.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  itemTestId, pickerTestId, reservedUiIds, scopeTestId, stateTestIds, uiIds, uiItemBases, uiPickerPrefixes, uiScopes,
  type TestIdItemBase, type TestIdScope,
} from "../test-ids.ts";
import { createInstanceKeys, createSessionSalt } from "./instance-keys.ts";
import { sessionInstanceKeys } from "./session-instance-keys.ts";
import { findDuplicateIds, INSTANCE_KEY, staticIdProblems, staticIdRules, TestIdError, TEST_ID_STATIC, type InstanceKey } from "./test-id-rules.ts";

const flatten = (value: unknown): string[] =>
  typeof value === "string" ? [value] : Object.values(value as Record<string, unknown>).flatMap(flatten);

const wired = flatten(uiIds);
const reserved = flatten(reservedUiIds);
const scopes = flatten(uiScopes) as TestIdScope[];
const bases = flatten(uiItemBases);
// Picker prefixes are expanded by AccountPicker into open|clear|close.
const pickerExpansions: string[] = uiPickerPrefixes.flatMap((prefix) => (["open", "clear", "close"] as const).map((part) => pickerTestId(prefix, part)));
const scopeExpansions: string[] = scopes.flatMap((scope) => Object.values(stateTestIds(scope)));

describe("registry", () => {
  it("every registered identifier follows vf.<area>.<feature>.<element>", () => {
    for (const id of [...wired, ...reserved, ...scopes, ...bases, ...pickerExpansions, ...scopeExpansions]) {
      assert.deepEqual(staticIdProblems(id), [], id);
      assert.match(id, TEST_ID_STATIC);
    }
  });

  it("no identifier is registered twice anywhere", () => {
    const all = [...wired, ...reserved, ...scopes, ...bases, ...pickerExpansions, ...scopeExpansions];

    assert.deepEqual(findDuplicateIds(all), []);
  });

  it("a scope never equals a wired id it would shadow", () => {
    for (const scope of scopes) {
      assert.ok(!wired.includes(scope), scope);
      assert.ok(!wired.some((id) => id.startsWith(`${scope}.`)), `${scope} collides with a wired id`);
    }
  });

  it("keeps the contract names from PR #148 and from the project brief", () => {
    for (const id of ["vf.home.expenses", "vf.expense.amount", "vf.expense.submit", "vf.home.screen"]) {
      assert.ok(wired.includes(id), id);
    }

    for (const id of [
      "vf.auth.login.email", "vf.home.profile", "vf.home.ai", "vf.home.menu",
      "vf.home.widget.savings.details", "vf.home.widget.budget.more", "vf.navigation.add",
      "vf.goal.save", "vf.overlay.confirm.accept", "vf.state.retry",
    ]) {
      assert.ok(reserved.includes(id), id);
    }
  });

  it("is ASCII-only, so no translated string can be an identifier", () => {
    for (const id of [...wired, ...reserved, ...scopes, ...bases]) {
      assert.doesNotMatch(id, /[^\x00-\x7F]/, id);
    }
  });
});

describe("rules reject unsafe or unstable identifiers", () => {
  it("catches every forbidden source", () => {
    const bad: Record<string, string> = {
      "vf.home": "too few segments",
      "VF.home.profile": "uppercase prefix",
      "vf.Home.profile": "uppercase segment",
      "vf.home.My Button": "space",
      "vf.home.профіль": "translated string",
      "vf.user.john@example.com": "email",
      "vf.account.123e4567-e89b-12d3-a456-426614174000": "uuid",
      "vf.expense.amount.1200": "numeric index / amount",
      "vf.expense.amount.12345": "long digits",
      "vf.accounts.eur.balance": "currency segment",
      "vf.auth.token.eyJhbGciOiJIUzI1": "token-like",
      "vf.a.b.c.d.e.f": "too many segments",
    };

    for (const [id, why] of Object.entries(bad)) {
      assert.notDeepEqual(staticIdProblems(id), [], `${id} (${why}) must be rejected`);
    }
  });

  it("rejects a multi-digit suffix, which looks like an amount or an index", () => {
    assert.deepEqual(staticIdRules("vf.expense.amount_999"), ["number_suffix"]);
    assert.deepEqual(staticIdRules("vf.expense.step_2"), []);
  });

  // A pattern cannot recognise translated words or names written in ASCII. These
  // pass the FORMAT check and are kept out only by registry membership and review.
  it("states its limit: ASCII words and names are well formed", () => {
    for (const id of ["vf.home.speichern", "vf.user.john_smith"]) {
      assert.deepEqual(staticIdRules(id), [], id);
      assert.ok(![...wired, ...reserved, ...scopes, ...bases].includes(id), "and it is not registered");
    }
  });

  it("accepts the legacy single-word and compound elements", () => {
    for (const id of ["vf.home.scan_receipt", "vf.expense.category_close", "vf.home.widget.savings.details"]) {
      assert.deepEqual(staticIdProblems(id), [], id);
    }
  });
});

describe("instance keys for repeated components", () => {
  const keys = createInstanceKeys("session-salt-1");
  const RAW = "9f1c2b7e-0d4a-4a52-9b0f-3c1a5e6d7f80";

  it("are deterministic, opaque and well formed", () => {
    const key = keys.keyFor("expense_row", RAW);

    assert.match(key, INSTANCE_KEY);
    assert.equal(key, keys.keyFor("expense_row", RAW));
    assert.ok(!key.includes("9f1c"), "must not embed the raw id");
    assert.equal(itemTestId(uiItemBases.expenseRow, key), `${uiItemBases.expenseRow}.${key}`);
  });

  it("stay the same when the list is reordered, filtered or re-rendered", () => {
    const ids = ["a1", "b2", "c3", "d4"];
    const before = new Map(ids.map((id) => [id, keys.keyFor("expense_row", id)]));

    for (const id of [...ids].reverse().filter((value) => value !== "b2")) {
      assert.equal(before.get(id), keys.keyFor("expense_row", id));
    }
  });

  // R-01: a delimiter join made these pairs identical.
  it("keeps a delimiter inside an id or placement from shifting the tuple", () => {
    assert.notEqual(keys.keyFor("row", "a|b", "c"), keys.keyFor("row", "a", "b|c"));

    const tuples: [string, string][] = [
      ["a|b", "c"], ["a", "b|c"], ["a|b|c", ""], ["", "a|b|c"], ["a", "|b|c"],
      ['a","b', "c"], ["a", 'b","c'], ["a\\", "b"], ["a", "\\b"], ["a,b", "c"], ["a", "b,c"],
    ];
    const produced = tuples.map(([id, placement]) => keys.keyFor("row", id, placement));

    assert.deepEqual(findDuplicateIds(produced), []);
  });

  it("handles unicode, lone surrogates and an empty optional placement", () => {
    const unicode = ["Ёлка", "Елка", "\u00E9", "e\u0301", "\u{1F600}", "\uD800", "\uDC00"];

    assert.deepEqual(findDuplicateIds(unicode.map((id) => keys.keyFor("row", id))), []);
    assert.equal(keys.keyFor("row", "x"), keys.keyFor("row", "x", ""), "omitted placement is the empty placement");
    assert.equal(keys.keyFor("row", "x"), keys.keyFor("row", "x", undefined));
  });

  it("gives a repeated entity one key and each placement its own", () => {
    const list = ["x", "x", "x"].map((id) => keys.keyFor("row", id));
    const placements = ["", "home_widget", "picker", "detail"].map((placement) => keys.keyFor("row", "x", placement));

    assert.equal(new Set(list).size, 1);
    assert.equal(new Set(placements).size, 4);
  });

  it("differ per entity, per kind and per session salt", () => {
    const base = keys.keyFor("expense_row", "x");

    assert.notEqual(base, keys.keyFor("expense_row", "y"));
    assert.notEqual(base, keys.keyFor("income_row", "x"));
    assert.notEqual(base, createInstanceKeys("session-salt-2").keyFor("expense_row", "x"));
  });

  it("the running app has one source, so a key is stable across imports", () => {
    assert.equal(sessionInstanceKeys.keyFor("row", RAW), sessionInstanceKeys.keyFor("row", RAW));
  });

  // Evidence for one fixture, not a proof: a 53-bit hash can collide.
  it("showed no collision in a 5000-entity fixture", () => {
    const seen = new Set<string>();

    for (let index = 0; index < 5000; index += 1) {
      seen.add(keys.keyFor("expense_row", `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`));
    }

    assert.equal(seen.size, 5000);
  });

  it("validates its inputs", () => {
    assert.throws(() => createInstanceKeys("abc"), RangeError);
    assert.throws(() => keys.keyFor("Expense Row", "x"), RangeError);
    assert.throws(() => keys.keyFor("row", 12 as unknown as string), TestIdError);
    assert.throws(() => itemTestId(uiItemBases.expenseRow, "12345" as InstanceKey), TestIdError);
    assert.throws(() => itemTestId(uiItemBases.expenseRow, "kabcdefghij.extra" as InstanceKey), TestIdError);
  });

  it("session salts come from the injected random source and are not constant", () => {
    assert.equal(createSessionSalt(() => Uint8Array.from([1, 2, 255, 0])), "0102ff00");
    assert.notEqual(createSessionSalt(), createSessionSalt());
  });
});

// R-03: only registered names can be turned into identifiers.
describe("central identifier construction", () => {
  const key = createInstanceKeys("session-salt-1").keyFor("row", "x");
  const rule = (name: string) => (error: unknown) => error instanceof TestIdError && error.rule === name;

  it("expands a registered scope into four distinct ids", () => {
    const home = stateTestIds(uiScopes.home.summary);

    assert.deepEqual(home, {
      loading: "vf.home.summary.loading",
      empty: "vf.home.summary.empty",
      error: "vf.home.summary.error",
      retry: "vf.home.summary.retry",
    });
    assert.deepEqual(findDuplicateIds(Object.values(home)), []);
  });

  it("builds picker and row ids from registered parts only", () => {
    assert.equal(pickerTestId(uiIds.expense.account, "open"), "vf.expense.account.open");
    assert.equal(itemTestId(uiItemBases.expenseCategoryOption, key), `vf.expense.category_option.${key}`);
  });

  it("refuses unregistered, well-formed-looking and user-controlled names at runtime", () => {
    for (const bad of ["vf.home.other", "demo@example.invalid", "", "__proto__", "toString"]) {
      assert.throws(() => stateTestIds(bad as TestIdScope), rule("unregistered_scope"));
      assert.throws(() => scopeTestId(bad as TestIdScope, "retry"), rule("unregistered_scope"));
      assert.throws(() => itemTestId(bad as TestIdItemBase, key), rule("unregistered_base"));
      assert.throws(() => pickerTestId(bad as typeof uiIds.expense.account, "open"), rule("unregistered_prefix"));
    }

    assert.throws(() => scopeTestId(uiScopes.home.summary, "john_smith" as "retry"), rule("unknown_part"));
    assert.throws(() => pickerTestId(uiIds.expense.account, "john_smith" as "open"), rule("unknown_part"));
  });

  // Never called: `tsc` fails if any of these lines starts to type-check.
  it("is closed at the type level too", () => {
    const rejectedByTypes = () => {
      // @ts-expect-error an unregistered scope
      stateTestIds("vf.home.other");
      // @ts-expect-error an unregistered base
      itemTestId("vf.activity.other_row", key);
      // @ts-expect-error a plain string is not an instance key
      itemTestId(uiItemBases.expenseRow, "kabcdefghij");
      // @ts-expect-error an unregistered picker prefix
      pickerTestId("vf.expense.title", "open");
    };

    assert.equal(typeof rejectedByTypes, "function");
  });
});

// R-02: a rejected value may be personal or financial data, so it is never echoed.
describe("diagnostics never repeat the rejected value", () => {
  const sensitive = {
    email: "vf.demo.person@example.invalid",
    name: "John Smithson",
    account: "DE89370400440532013000",
    amount: "vf.expense.amount.98765",
    token: "vf.auth.token.eyJhbGciOiJIUzI1NiJ9abcdef",
  };
  const key = createInstanceKeys("session-salt-1").keyFor("row", "x");

  const attempts = (value: string): (() => unknown)[] => [
    () => stateTestIds(value as TestIdScope),
    () => scopeTestId(value as TestIdScope, "error"),
    () => scopeTestId(uiScopes.home.summary, value as "error"),
    () => pickerTestId(value as typeof uiIds.expense.account, "open"),
    () => itemTestId(value as TestIdItemBase, key),
    () => itemTestId(uiItemBases.expenseRow, value as InstanceKey),
    () => createInstanceKeys("session-salt-1").keyFor(value, "x"),
  ];

  for (const [kind, value] of Object.entries(sensitive)) {
    it(`keeps a synthetic ${kind} out of exceptions and helper output`, () => {
      for (const attempt of attempts(value)) {
        assert.throws(attempt, (error: Error) => {
          const text = `${error.name} ${error.message} ${error.stack?.split("\n")[0]} ${JSON.stringify(error)}`;

          assert.ok(!text.includes(value), "the value was echoed");
          assert.ok(!/Smithson|example\.invalid|DE8937|98765|eyJ/.test(text), "a fragment was echoed");

          return true;
        });
      }

      const output = JSON.stringify([staticIdProblems(value), staticIdRules(value), findDuplicateIds([value, value])]);

      assert.ok(!output.includes(value));
      assert.ok(!/Smithson|example\.invalid|DE8937|98765|eyJ/.test(output));
    });
  }

  it("reports duplicates by position", () => {
    assert.deepEqual(findDuplicateIds(["a", "b", "a", "a"]), [{ first: 0, second: 2 }, { first: 0, second: 3 }]);
  });
});
