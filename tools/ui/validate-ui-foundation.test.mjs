import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { analyzeSource, compareWithBaseline, controlKey, findControls, findHexColors, findRawTestIds } from "./scan.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
// The path matters: imports are resolved from it and matched to the real modules.
const FIXTURE = "apps/mobile/src/features/fixture/fixture.tsx";
const IMPORTS =
  `import { itemTestId, pickerTestId, scopeTestId, stateTestIds, uiIds, uiItemBases, uiPickerPrefixes, uiScopes } from "../../ui/test-ids";\n` +
  `import { sessionInstanceKeys } from "../../ui/testing/session-instance-keys";\n`;
const rules = (body, options) => findRawTestIds(IMPORTS + body, FIXTURE, options).map((hit) => hit.rule);
const screen = (jsx) => findRawTestIds(`${IMPORTS}export function S({ a, testID, testIDPrefix, scope, row }) { return ${jsx}; }`, FIXTURE);

describe("raw identifier values (R-04)", () => {
  const REJECTED = {
    "attribute string": '<View testID="vf.x.y" />',
    "expression string": "<View testID={'vf.x.y'} />",
    "no-substitution template": "<View testID={`vf.x.y`} />",
    "template with a substitution": "<View testID={`vf.row.${row.name}`} />",
    "template built from a prop": "<View testID={`${testIDPrefix}.open`} />",
    "conditional literal": '<View testID={a ? "vf.x.y" : undefined} />',
    "nested conditional literal": '<View testID={a ? (row ? undefined : "vf.x.y") : uiIds.expense.title} />',
    "nullish fallback": '<View testID={testIDPrefix ?? "vf.x.y"} />',
    "logical and": '<View testID={a && "vf.x.y"} />',
    concatenation: '<View testID={"vf.row." + row.id} />',
    "concatenation without a vf prefix": '<View testID={testIDPrefix + ".open"} />',
    parenthesized: '<View testID={(("vf.x.y"))} />',
    multiline: '<View\n  testID={\n    a\n      ? `vf.x.${a}`\n      : undefined\n  }\n/>',
    "prefix prop": '<AccountPicker testIDPrefix="vf.x.y" />',
    "scope prop": "<QueryBoundary testIDScope={`vf.x.${a}`} />",
    "object spread later": '<View {...{ testID: "vf.x.y" }} />',
    "unapproved helper": "<View testID={makeId(row.name)} />",
    "bare attribute": "<View testID />",
  };

  for (const [name, jsx] of Object.entries(REJECTED)) {
    test(`rejects: ${name}`, () => {
      assert.ok(screen(jsx).length > 0);
    });
  }

  test("follows a constant and a local helper to the literal behind them", () => {
    assert.ok(rules('const ID = "vf.x.y"; const S = () => <View testID={ID} />;').length > 0);
    assert.ok(rules("const make = (n) => `row.${n}`; const S = ({ n }) => <View testID={make(n)} />;").includes("template-construction"));
    assert.ok(rules('function make() { return "x"; } const S = () => <View testID={make()} />;').includes("raw-literal"));
    assert.ok(rules('const IDS = { a: "vf.x.y" };').includes("raw-id-literal"));
  });

  test("does not trust a builder name that is not the registry's", () => {
    const local = 'const itemTestId = (n) => "row" + n; const S = ({ n }) => <View testID={itemTestId(n)} />;';

    assert.ok(findRawTestIds(local, "fixture.tsx").length > 0);
  });

  const ACCEPTED = {
    registry: "<View testID={uiIds.expense.title} />",
    "variable from a prop": "<View testID={testID} />",
    "member of props": "<View testID={row.testID} />",
    undefined: "<View testID={undefined} />",
    "conditional builder": '<View testID={testIDPrefix ? pickerTestId(testIDPrefix, "open") : undefined} />',
    "scope builder": '<View testID={scope ? scopeTestId(scope, "retry") : undefined} />',
    "state ids member": "<View testID={stateTestIds(scope).retry} />",
    "row builder with a forwarded key": "<View testID={itemTestId(uiItemBases.accountRow, row.instanceKey)} />",
    "row builder with a session key": '<View testID={itemTestId(uiItemBases.expenseRow, sessionInstanceKeys.keyFor("expense_row", row.id))} />',
    "unrelated strings": '<View title="vf is great" accessibilityLabel={`${a} items`} />',
  };

  for (const [name, jsx] of Object.entries(ACCEPTED)) {
    test(`accepts: ${name}`, () => {
      assert.deepEqual(screen(jsx), []);
    });
  }

  test("accepts a local helper built on a registry builder", () => {
    assert.deepEqual(
      rules('const scoped = (s, p) => (s ? scopeTestId(s, p) : undefined); const S = ({ s }) => <View testID={scoped(s, "retry")} />;'),
      [],
    );
  });

  test("ignores comments and documentation examples", () => {
    assert.deepEqual(rules('// <View testID="vf.x.y" />\n/* testID={`vf.${x}`} */\nconst text = "example: testID=vf.x";'), []);
  });

  test("lets only the registry write identifiers as strings", () => {
    assert.deepEqual(rules('export const ids = { a: "vf.x.y" };', { allowRawLiterals: true }), []);
  });

  test("gives a position and a rule, never the rejected text (R-02)", () => {
    const hits = findRawTestIds('const S = () => <View testID="vf.demo.person@example.invalid" />;\nconst T = ["vf.amount.98765"];', "f.tsx");

    assert.equal(hits.length, 2);
    assert.deepEqual(Object.keys(hits[0]).sort(), ["column", "line", "prop", "rule"]);
    assert.doesNotMatch(JSON.stringify(hits), /person|example|98765/);
  });
});

describe("interactive elements without an identifier (R-05)", () => {
  const find = (jsx) => findControls(`export function S() { return ${jsx}; }`, "f.tsx");
  const missing = (jsx) => find(jsx).filter((control) => !control.hasId).map((control) => control.element);

  test("finds every interactive primitive and known wrapper", () => {
    assert.deepEqual(
      missing(`<>
        <Pressable onPress={go} /><Pressable onLongPress={go} /><TextInput /><Button title="x" /><Switch />
        <TouchableOpacity onPress={go} /><TouchableHighlight onPress={go} /><Text onPress={go}>x</Text><RefreshControl />
        <Link href="/x">x</Link><AccountPicker /><RetryAction /><LoadError /><InlineError /><QueryBoundary />
      </>`),
      ["Pressable", "Pressable", "TextInput", "Button", "Switch", "TouchableOpacity", "TouchableHighlight", "Text", "RefreshControl",
       "Link", "AccountPicker", "RetryAction", "LoadError", "InlineError", "QueryBoundary"],
    );
  });

  test("ignores decorative wrappers and plain content", () => {
    assert.deepEqual(find("<><View /><Text>x</Text><Pressable style={s} /><Pressable onPress={(e) => e.stopPropagation()} /><ScrollView /></>"), []);
  });

  test("treats the child of <Link asChild> as the control", () => {
    assert.deepEqual(missing('<Link href="/x" asChild><Pressable style={s} /></Link>'), ["Pressable"]);
    assert.deepEqual(missing('<Link href="/x" asChild><Pressable testID={uiIds.home.inbox} /></Link>'), []);
  });

  test("accepts an id, also a conditional one, and resolves import aliases", () => {
    assert.deepEqual(missing('<><TextInput testID={uiIds.expense.title} /><AccountPicker testIDPrefix={p} /></>'), []);
    assert.deepEqual(missing("<TextInput testID={undefined} />"), ["TextInput"]);
    assert.deepEqual(
      findControls('import { Pressable as P } from "react-native"; const S = () => <P onPress={go} />;', "f.tsx").map((c) => c.element),
      ["Pressable"],
    );
  });

  const keyed = (source) => findControls(source, "a.tsx").filter((c) => !c.hasId).map((c) => ({ ...c, path: "a.tsx", key: controlKey("a.tsx", c) }));
  const OLD = "export function S() { return <Pressable onPress={save} />; }";
  const baseline = [{ key: keyed(OLD)[0].key, count: 1 }];

  test("identifies a legacy control by what it does, not by its line", () => {
    const moved = "// a new comment\n\n\nexport function S() {\n  return (\n    <Pressable\n      onPress={save}\n    />\n  );\n}";

    assert.deepEqual(compareWithBaseline(keyed(moved), baseline), { added: [], stale: [] });
  });

  test("fails a new control, a second copy of a legacy one and a changed handler", () => {
    assert.equal(compareWithBaseline(keyed("export function S() { return <><Pressable onPress={save} /><TextInput /></>; }"), baseline).added.length, 1);
    assert.equal(compareWithBaseline(keyed("export function S() { return <><Pressable onPress={save} /><Pressable onPress={save} /></>; }"), baseline).added.length, 1);
    assert.equal(compareWithBaseline(keyed("export function S() { return <Pressable onPress={remove} />; }"), baseline).added.length, 1);
  });

  test("reports, without failing, an entry that is no longer needed", () => {
    const migrated = keyed("export function S() { return <Pressable onPress={save} testID={uiIds.a} />; }");

    assert.deepEqual(compareWithBaseline(migrated, baseline), { added: [], stale: [{ key: baseline[0].key, unused: 1 }] });
  });
});

// A control of a screen: what is reported about its identifier.
const control = (jsx, before = "") => {
  const source = `${IMPORTS}export function S({ save, condition, user, account, expense, goal, transaction, session, profile, row, testID, testIDScope }) { ${before} return ${jsx}; }`;
  const result = analyzeSource(source, FIXTURE);

  return { rules: result.hits.map((hit) => hit.rule), presence: result.controls.map((c) => c.presence), hasId: result.controls.map((c) => c.hasId) };
};
const press = (value) => `<Pressable onPress={save} testID={${value}} />`;

describe("identifiers that can never be there (B-01)", () => {
  const ABSENT = {
    "parenthesized undefined (reviewer)": "(undefined)",
    "type-asserted undefined (reviewer)": "undefined as string | undefined",
    "conditional with two undefined branches (reviewer)": "condition ? undefined : undefined",
    undefined: "undefined",
    null: "null",
    false: "false",
    "empty string": '""',
    "empty template": "``",
    "non-null assertion": "undefined!",
    satisfies: "undefined satisfies string | undefined",
    "nested wrappers": "((undefined as any)!)",
    void: "void 0",
    "logical and": "condition && undefined",
    "literal false guard": "false && uiIds.expense.title",
    "dead branch": "false ? uiIds.expense.title : undefined",
    "logical or": "false || null",
    "nullish coalescing": "undefined ?? null",
    "nested conditional": "condition ? (save ? null : false) : undefined",
  };

  for (const [name, value] of Object.entries(ABSENT)) {
    test(`missing: ${name}`, () => {
      assert.deepEqual(control(press(value)).hasId, [false]);
    });
  }

  test("follows local constants and helpers to nothing", () => {
    assert.deepEqual(control(press("NONE"), "const NONE = undefined;").hasId, [false]);
    assert.deepEqual(control(press("B"), "const A = null; const B = A;").hasId, [false]);
    assert.deepEqual(control(press("none()"), "const none = () => undefined;").hasId, [false]);
  });

  const PARTIAL = {
    "a screen condition": "condition ? uiIds.expense.title : undefined",
    "and on a screen condition": "condition && uiIds.expense.title",
    "a constant that depends on a condition": "maybe",
  };

  for (const [name, value] of Object.entries(PARTIAL)) {
    test(`not always there, so not enough for a screen control: ${name}`, () => {
      const result = control(press(value), "const maybe = condition ? uiIds.expense.title : null;");

      assert.deepEqual([result.rules, result.presence, result.hasId], [[], ["partial"], [false]]);
    });
  }

  const OPTIONAL = {
    "forwarded prop": "testID",
    "forwarded scope guards its builder": 'testIDScope ? scopeTestId(testIDScope, "retry") : undefined',
    "forwarded scope with and": 'testIDScope && scopeTestId(testIDScope, "retry")',
    "comparison with undefined": 'testIDScope !== undefined ? scopeTestId(testIDScope, "retry") : undefined',
    "local helper with a forwarded scope": 'scoped(testIDScope, "retry")',
    "forwarded prop with an undefined fallback": "testID ?? undefined",
  };

  for (const [name, value] of Object.entries(OPTIONAL)) {
    test(`optional forwarding stays valid: ${name}`, () => {
      const result = control(press(value), "const scoped = (s, p) => (s ? scopeTestId(s, p) : undefined);");

      assert.deepEqual([result.rules, result.presence, result.hasId], [[], ["optional"], [true]]);
    });
  }

  test("a wrapper given no scope is missing its identifier", () => {
    assert.deepEqual(control("<QueryBoundary testIDScope={(undefined)} />").hasId, [false]);
    assert.deepEqual(control("<QueryBoundary testIDScope={condition ? uiScopes.home.summary : undefined} />").hasId, [false]);
  });
});

describe("only approved identifier origins (B-02)", () => {
  const DOMAIN = [
    "user.email", "user.name", "account.id", "account.number", "expense.amount", "goal.name", "transaction.description",
    "session.access_token", "profile.phone", "row.id", 'account["id"]', "user?.email", 'user?.["email"]', "user!.email",
    "(user.email as string)", "user.profile.email",
  ];

  for (const value of DOMAIN) {
    test(`rejects ${value}`, () => {
      assert.deepEqual(control(press(value)).rules, ["unapproved-source"]);
    });
  }

  const INDIRECT = {
    "local alias": ["id", "const id = user.email;"],
    "alias of an alias": ["b", "const a = account.id; const b = a;"],
    destructuring: ["email", "const { email } = user;"],
    "renamed destructuring": ["testID", "const { email: testID } = user;"],
    "nested destructuring": ["phone", "const { contact: { phone } } = profile;"],
    "array destructuring": ["first", "const [first] = user;"],
    reassigned: ["id", "let id = uiIds.expense.title; id = user.email;"],
    "mutated constant object": ["ids.save", "const ids = { save: uiIds.expense.title }; ids.save = user.email;"],
    "constant object member": ["ids.save", "const ids = { save: user.email };"],
    "array element": ["ids[0]", "const ids = [user.email];"],
    "nullish fallback": ["user.email ?? uiIds.expense.title", ""],
    "fallback after an approved value": ["uiIds.expense.title || user.email", ""],
    "one branch": ["condition ? uiIds.expense.title : user.email", ""],
    "dead branch": ["false ? user.email : uiIds.expense.title", ""],
    "local helper": ["pick(user.email)", "const pick = (value) => value;"],
    "helper default": ["pick()", "const pick = (value = user.email) => value;"],
    conversion: ["String(user.email)", ""],
    "array join": ["[user.email].join()", ""],
    "registry indexed by data": ["uiIds.expense[user.email]", ""],
    "opaque key without a base": ['sessionInstanceKeys.keyFor("row", row.id)', ""],
    "scope builder fed with data": ['scopeTestId(user.email, "retry")', ""],
    "row builder fed with a record id": ["itemTestId(uiItemBases.accountRow, account.id)", ""],
    "row builder with a data base": ['itemTestId(row.base, sessionInstanceKeys.keyFor("row", row.id))', ""],
    "helper fed with data": ['scoped(user.email, "retry")', "const scoped = (s, p) => (s ? scopeTestId(s, p) : undefined);"],
    "unknown global": ["window.location", ""],
  };

  for (const [name, [value, before]] of Object.entries(INDIRECT)) {
    test(`rejects: ${name}`, () => {
      assert.ok(control(press(value), before).rules.length > 0);
    });
  }

  test("rejects data in spreads, object properties and prop assignment", () => {
    for (const [jsx, before] of [
      ["<View {...{ testID: user.email }} />", ""],
      ['<View {...{ ["testID"]: user.email }} />', ""],
      ["<View {...props} />", "const testID = user.email; const props = { testID };"],
      ["<View {...props} />", "const props = {}; props.testID = user.email;"],
    ]) {
      assert.ok(control(jsx, before).rules.length > 0, jsx);
    }
  });

  test("does not trust a look-alike registry, a reserved id or an imported value", () => {
    const view = (line, value) => findRawTestIds(`${line}\nexport const S = () => <View testID={${value}} />;`, FIXTURE).map((h) => h.rule);

    assert.deepEqual(view('import { uiIds } from "./test-ids";', "uiIds.home.accounts"), ["unverified-source"]);
    assert.deepEqual(view('import { reservedUiIds } from "../../ui/test-ids";', "reservedUiIds.home.ai"), ["reserved-id"]);
    assert.deepEqual(view('import { ID } from "./constants";', "ID"), ["unverified-source"]);
    assert.deepEqual(view('import { build } from "./helpers";', "build()"), ["unapproved-helper"]);
    // A parameter that shadows the registry name is not the registry.
    assert.deepEqual(findRawTestIds('import { uiIds } from "../../ui/test-ids";\nexport const S = (uiIds) => <View testID={uiIds.home} />;', FIXTURE).map((h) => h.rule), ["unapproved-source"]);
  });

  test("accepts every approved way of naming the registry", () => {
    for (const [line, value] of [
      ['import { uiIds } from "../../ui/test-ids";', "uiIds.home.accounts"],
      ['import { uiIds as ids } from "../../ui/test-ids.ts";', "ids.home.accounts"],
      ['import * as registry from "../../ui/test-ids";', "registry.uiIds.home.accounts"],
      ['import { uiIds } from "../../ui";', 'uiIds["home"]["accounts"]'],
      ['import { uiIds } from "@/src/ui/test-ids";', "uiIds?.home!.accounts as string"],
      ['import { uiIds } from "../../ui/test-ids";\nconst home = uiIds.home;', "home.accounts"],
      ['import { uiIds } from "../../ui/test-ids";\nconst { accounts } = uiIds.home;', "accounts"],
      ['import { uiIds } from "../../ui/test-ids";\nconst LOCAL = { save: uiIds.home.accounts };', "LOCAL.save"],
    ]) {
      assert.deepEqual(findRawTestIds(`${line}\nexport const S = () => <View testID={${value}} />;`, FIXTURE), [], value);
    }
  });

  test("accepts forwarding under an id prop name", () => {
    for (const source of [
      "export const R = ({ testID }) => <View testID={testID} />;",
      "export const R = ({ testIDScope: scope }) => <View testIDScope={scope} />;",
      "export const R = (props) => <View testID={props.testID} />;",
      "export function R(props) { const { testIDPrefix } = props; return <View testIDPrefix={testIDPrefix} />; }",
      "export const R = ({ items }) => items.map((item) => <View testID={item.testID} />);",
    ]) {
      assert.deepEqual(findRawTestIds(source, FIXTURE), [], source);
    }
  });

  test("forwarding does not cover a positional parameter or an unapproved default", () => {
    assert.ok(findRawTestIds("export const R = (testID) => <View testID={testID.value} />;", FIXTURE).length > 0);
    assert.ok(findRawTestIds("export const R = ({ value }) => <View testID={value} />;", FIXTURE).length > 0);
    assert.ok(findRawTestIds('export const R = ({ testID = "x" }) => <View testID={testID} />;', FIXTURE).length > 0);
  });

  test("never repeats the source expression or a value", () => {
    const hits = findRawTestIds('const S = ({ user }) => <View testID={user.email ?? "person@example.invalid"} />;', FIXTURE);

    assert.ok(hits.length > 0);
    assert.doesNotMatch(JSON.stringify(hits), /email|person|example/);
  });
});

describe("wired ids are found however they are written (B-03)", () => {
  const placed = (jsx, before = "") => analyzeSource(`${IMPORTS}${before}\nexport const S = ({ c, row, testID }) => ${jsx};`, FIXTURE).placements.map((p) => p.id);
  const ONE = ["uiIds.home.accounts"];
  const SAME = [
    "<View testID={uiIds.home.accounts} />",
    "<View testID={ uiIds.home.accounts } />",
    "<View testID={\tuiIds.home.accounts\t} />",
    "<View\n  testID={\n    uiIds.home.accounts\n  }\n/>",
    "<View testID={(uiIds.home.accounts)} />",
    "<View testID={uiIds.home.accounts as string} />",
    "<View testID={uiIds.home.accounts!} />",
    'uiIds && <View testID={uiIds["home"]["accounts"]} />',
    "<View testID={c ? uiIds.home.accounts : uiIds.home.accounts} />",
    "<View {...{ testID: uiIds.home.accounts }} />",
  ];

  for (const jsx of SAME) {
    test(`counts ${JSON.stringify(jsx)}`, () => {
      assert.deepEqual(placed(jsx), ONE);
    });
  }

  test("counts aliases, renamed imports, helpers and constant objects", () => {
    assert.deepEqual(placed("<View testID={accountsId} />", "const accountsId = uiIds.home.accounts;"), ONE);
    assert.deepEqual(placed("<View testID={get()} />", "const get = () => uiIds.home.accounts;"), ONE);
    assert.deepEqual(placed("<View testID={LOCAL.a} />", "const LOCAL = { a: uiIds.home.accounts };"), ONE);
    assert.deepEqual(placed("<View {...LOCAL} />", "const LOCAL = { testID: uiIds.home.accounts };"), ONE);
    assert.deepEqual(placed("<View testID={ids.home.accounts} />", 'import { uiIds as ids } from "../../ui/test-ids";'), ONE);
  });

  test("counts one placement per element, and every element", () => {
    assert.deepEqual(placed("<><View testID={uiIds.home.accounts} /><View testID={ uiIds.home.accounts } /></>"), [...ONE, ...ONE]);
  });

  test("counts nothing that is not a JSX assignment of a wired id", () => {
    for (const jsx of [
      "<View title={uiIds.home.accounts} />",
      '<View title="testID={uiIds.home.accounts}" />',
      "<View>{/* testID={uiIds.home.accounts} */}</View>",
      "<View testIDScope={uiScopes.home.summary} />",
      '<View testID={pickerTestId(uiPickerPrefixes[0], "open")} />',
      '<View testID={itemTestId(uiItemBases.expenseRow, sessionInstanceKeys.keyFor("expense_row", row.id))} />',
      "<View testID={testID} />",
    ]) {
      assert.deepEqual(placed(jsx, "// testID={uiIds.home.accounts}\nconst unused = uiIds.home.accounts;"), [], jsx);
    }
  });
});

describe("scopes, prefixes and item bases are not complete identifiers (B-04)", () => {
  const view = (value, before = "", imports = IMPORTS) =>
    findRawTestIds(`${imports}export function S({ save, condition, testID, testIDScope, testIDPrefix, props }) { ${before} return <View testID={${value}} />; }`, FIXTURE).map((hit) => hit.rule);

  const INCOMPLETE = {
    "item base": ["uiItemBases.accountRow"],
    "another item base": ["uiItemBases.expenseCategoryOption"],
    "whole base namespace": ["uiItemBases"],
    scope: ["uiScopes.home.summary"],
    "picker prefix": ["uiPickerPrefixes[0]"],
    "static element access": ['uiItemBases["accountRow"]'],
    "parentheses and assertions": ["((uiItemBases.accountRow) as string)!"],
    "local alias": ["base", "const base = uiItemBases.accountRow;"],
    "alias of an alias": ["b", "const a = uiScopes.home; const b = a.summary;"],
    destructuring: ["accountRow", "const { accountRow } = uiItemBases;"],
    "constant object": ["LOCAL.id", "const LOCAL = { id: uiItemBases.accountRow };"],
    "local helper": ["get()", "const get = () => uiItemBases.accountRow;"],
    "one branch": ["condition ? uiIds.expense.title : uiItemBases.accountRow"],
    fallback: ["testID ?? uiScopes.home.summary"],
    "forwarded scope": ["testIDScope"],
    "forwarded prefix": ["testIDPrefix"],
    "forwarded scope of props": ["props.testIDScope"],
  };

  for (const [name, [value, before]] of Object.entries(INCOMPLETE)) {
    test(`rejects as testID: ${name}`, () => {
      assert.deepEqual(view(value, before), ["incomplete-identifier"]);
    });
  }

  test("rejects a base behind a renamed or namespace import", () => {
    assert.deepEqual(view("bases.accountRow", "", 'import { uiItemBases as bases } from "../../ui/test-ids";\n'), ["incomplete-identifier"]);
    assert.deepEqual(view("ids.uiScopes.home.summary", "", 'import * as ids from "../../ui/test-ids";\n'), ["incomplete-identifier"]);
  });

  test("rejects a base in a spread object and in a prop assignment", () => {
    assert.deepEqual(rules("const S = () => <View {...{ testID: uiItemBases.accountRow }} />;"), ["incomplete-identifier"]);
    assert.deepEqual(rules("const S = () => { const props = {}; props.testID = uiScopes.home.summary; return <View {...props} />; };"), ["incomplete-identifier"]);
  });

  test("rejects every control that shares one base", () => {
    const two = "<><Pressable onPress={save} testID={uiItemBases.accountRow} /><Pressable onPress={save} testID={uiItemBases.accountRow} /></>";

    assert.deepEqual(control(two).rules, ["incomplete-identifier", "incomplete-identifier"]);
  });

  test("rejects the wrong kind of value as a scope or a prefix", () => {
    for (const jsx of [
      "<QueryBoundary testIDScope={uiItemBases.accountRow} />",
      "<QueryBoundary testIDScope={uiIds.home.accounts} />",
      "<QueryBoundary testIDScope={testIDPrefix} />",
      "<AccountPicker testIDPrefix={uiScopes.home.summary} />",
      "<AccountPicker testIDPrefix={uiItemBases.expenseRow} />",
      '<AccountPicker testIDPrefix={pickerTestId(uiPickerPrefixes[0], "open")} />',
    ]) {
      assert.deepEqual(rules(`const S = ({ testIDPrefix }) => ${jsx};`), ["wrong-identifier-role"], jsx);
    }
  });

  test("accepts complete identifiers and each forwarding under its own name", () => {
    for (const jsx of [
      "<View testID={uiIds.home.accounts} />",
      '<View testID={itemTestId(uiItemBases.accountRow, sessionInstanceKeys.keyFor("account_row", row.id))} />',
      '<View testID={scopeTestId(uiScopes.home.summary, "retry")} />',
      "<View testID={stateTestIds(uiScopes.home.summary).retry} />",
      '<View testID={pickerTestId(uiPickerPrefixes[0], "open")} />',
      "<View testID={testID} />",
      "<QueryBoundary testIDScope={uiScopes.home.summary} />",
      "<QueryBoundary testIDScope={testIDScope} />",
      "<AccountPicker testIDPrefix={uiIds.expense.account} />",
      "<AccountPicker testIDPrefix={uiPickerPrefixes[0]} />",
      "<AccountPicker testIDPrefix={testIDPrefix} />",
    ]) {
      assert.deepEqual(rules(`const S = ({ row, testID, testIDScope, testIDPrefix }) => ${jsx};`), [], jsx);
    }
  });
});

test("hex colours are found outside comments only", () => {
  assert.deepEqual(findHexColors("const a = '#AABBCC'; // #112233\n/* #445566 */ const b = '#abcdef';"), ["#AABBCC", "#abcdef"]);
});

test("the repository passes its own validator", () => {
  const run = spawnSync(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", join(HERE, "validate-ui-foundation.mjs")], { encoding: "utf8" });

  assert.equal(run.status, 0, run.stderr);
});

describe("component library controls (B-05)", () => {
  const LIBRARY = 'import { AmountField, BottomSheet, Card, ConfirmDialog, ErrorState, IconButton, SelectField, TextField, FinancialWidget } from "../../ui/components";\n';
  const found = (jsx, imports = LIBRARY) =>
    findControls(`${imports}export function S() { return ${jsx}; }`, FIXTURE).map((c) => [c.element, c.hasId]);

  test("counts every library control that has no identifier", () => {
    assert.deepEqual(
      found("<><IconButton onPress={go} /><TextField onChangeText={go} /><AmountField onChangeText={go} /><SelectField onChange={go} /><BottomSheet /><ConfirmDialog /><FinancialWidget /><ErrorState onRetry={go} /><Card onPress={go} /></>"),
      ["IconButton", "TextField", "AmountField", "SelectField", "BottomSheet", "ConfirmDialog", "FinancialWidget", "ErrorState", "Card"].map((element) => [element, false]),
    );
  });

  test("leaves a card that cannot be pressed alone", () => {
    assert.deepEqual(found("<Card><View /></Card>"), []);
  });

  test("does not mistake a screen's own TextField for the library's", () => {
    assert.deepEqual(found("<TextField />", 'import { TextField } from "./rule-form-fields";\n'), []);
  });

  test("follows aliases, namespaces and conditions to the component behind a name (002A)", () => {
    const missing = (body, imports = LIBRARY) =>
      findControls(`${imports}export function S({ go }) { ${body} }`, FIXTURE).map((c) => [c.element, c.idProp, c.hasId]);

    assert.deepEqual(missing("const X = AmountField; return <X />;"), [["AmountField", "testID", false]]);
    assert.deepEqual(missing("return <UI.SelectField />;", 'import * as UI from "../../ui/components";\n'), [["SelectField", "testIDScope", false]]);
    assert.deepEqual(missing("const X = go ? Card : ConfirmDialog; return <X />;"), [["ConfirmDialog", "testIDScope", false]]);
    assert.deepEqual(missing("const P = Pressable; return <P onPress={go} />;", 'import { Pressable } from "react-native";\n'), [["Pressable", "testID", false]]);
    // A parameter or an unrelated local name proves nothing about the library.
    assert.deepEqual(missing("const X = go; return <X />;"), []);
  });

  test("does not follow an alias in circles", () => {
    assert.deepEqual(findControls("const A = B; const B = A; export const S = () => <A />;", FIXTURE), []);
  });

  test("accepts an option id only with a registry scope and an opaque key", () => {
    const rules = (value) =>
      findRawTestIds(
        'import { optionTestId, uiScopes } from "../../ui/test-ids";\nimport { sessionInstanceKeys } from "../../ui/testing/session-instance-keys";\n' +
          `export function S({ row }) { return <View testID={${value}} />; }`,
        FIXTURE,
      ).map((hit) => hit.rule);

    assert.deepEqual(rules('optionTestId(uiScopes.home.summary, sessionInstanceKeys.keyFor("select_option", row.key))'), []);
    assert.deepEqual(rules("optionTestId(uiScopes.home.summary, row.id)"), ["unapproved-builder-argument"]);
    assert.deepEqual(rules("optionTestId(uiScopes.home.summary)"), ["unapproved-builder-argument"]);
    assert.deepEqual(rules("uiScopes.home.summary"), ["incomplete-identifier"]);
  });
});
