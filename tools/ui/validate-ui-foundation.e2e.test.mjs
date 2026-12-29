// End-to-end: runs the real validator command and reads its exit code. Everything
// happens in a temporary copy of what the validator reads; the working tree is
// never written. All fixture data is synthetic.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
let copy;

before(() => {
  copy = mkdtempSync(join(tmpdir(), "vf-ui-validator-"));

  for (const path of ["docs", "tools/ui", "apps/mobile/src", "apps/mobile/app", "apps/mobile/package.json"]) {
    cpSync(join(ROOT, path), join(copy, path), { recursive: true });
  }

  symlinkSync(join(ROOT, "apps/mobile/node_modules"), join(copy, "apps/mobile/node_modules"), "dir");

  // A wired id that no screen uses, so a fixture can place it once. Copy only.
  const registry = join(copy, "apps/mobile/src/ui/test-ids.ts");
  const source = readFileSync(registry, "utf8");
  const patched = source.replace("export const uiIds = {", 'export const uiIds = {\n  fixture: { save: "vf.fixture.save" },');

  assert.notEqual(patched, source);
  writeFileSync(registry, patched);
});

after(() => {
  // Removes only the directory created above (the node_modules link, not its target).
  if (copy) rmSync(copy, { recursive: true, force: true });
});

const validate = () => {
  const run = spawnSync(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", join(copy, "tools/ui/validate-ui-foundation.mjs")], { encoding: "utf8" });

  return { status: run.status, output: `${run.stdout}${run.stderr}`, failures: run.stderr.split("\n").filter((line) => line.startsWith(" - ")).join("\n") };
};

const validateFixture = (jsx, declarations = "") => {
  const file = join(copy, "apps/mobile/src/features/zz-fixture/zz-fixture.tsx");

  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `import { Pressable, Text, View } from "react-native";
import { itemTestId, pickerTestId, scopeTestId, uiIds, uiItemBases, uiPickerPrefixes, uiScopes } from "../../ui/test-ids";
import { sessionInstanceKeys } from "../../ui/testing/session-instance-keys";

export function Fixture({ save, condition, user, account, expense, rows, testIDScope }: any) {
  ${declarations}
  return ${jsx};
}
`);

  try {
    return validate();
  } finally {
    rmSync(dirname(file), { recursive: true, force: true });
  }
};

const press = (value) => `<Pressable onPress={save} testID={${value}} />`;
const MISSING = /Pressable in Fixture has no testID/;
const DUPLICATE = /uiIds\.home\.accounts is placed on 2 elements/;
const INCOMPLETE = /incomplete-identifier in testID/;
// Nothing from the rejected source may reach a diagnostic.
const SENSITIVE = /user\.|email|account\.id|expense\.amount|person|4321/;

test("the untouched copy passes", () => {
  const run = validate();

  assert.equal(run.status, 0, run.output);
});

describe("negative scenarios fail the command", () => {
  const SCENARIOS = [
    ["interactive control without testID", "<Pressable onPress={save} />", MISSING],
    ["testID={undefined}", press("undefined"), MISSING],
    ["parenthesized undefined", press("(undefined)"), MISSING],
    ["type-asserted undefined", press("undefined as string | undefined"), MISSING],
    ["conditional with all branches absent", press("condition ? undefined : undefined"), MISSING],
    ["id that is not always there", press("condition ? uiIds.fixture.save : undefined"), /Pressable in Fixture does not always have a testID/],
    ["direct user.email", press("user.email"), /unapproved-source in testID/],
    ["direct account.id", press("account.id"), /unapproved-source in testID/],
    ["direct financial amount", press("expense.amount"), /unapproved-source in testID/],
    ["data behind an alias", press("label"), /unapproved-source in testID/, "const { email: label } = user;"],
    ["raw string identifier", press('"vf.demo.person@example.invalid"'), /raw-literal in testID/],
    ["template identifier", press("`vf.row.${expense.amount}`"), /template-construction in testID/],
    ["duplicate registry id", press("uiIds.home.accounts"), DUPLICATE],
    ["duplicate registry id with spaces", "<Pressable onPress={save} testID={ uiIds.home.accounts } />", DUPLICATE],
    ["duplicate registry id across lines", "<Pressable\n    onPress={save}\n    testID={\n      uiIds.home.accounts\n    }\n  />", DUPLICATE],
    ["duplicate registry id through an alias", press("accountsId"), DUPLICATE, "const accountsId = uiIds.home.accounts;"],
    [
      "two controls sharing one dynamic item base",
      "<View>\n    <Pressable onPress={save} testID={uiItemBases.accountRow} />\n    <Pressable onPress={save} testID={uiItemBases.accountRow} />\n  </View>",
      INCOMPLETE,
    ],
    ["scope as a native testID", press("uiScopes.home.summary"), INCOMPLETE],
    ["item base through element access", press('uiItemBases["expenseCategoryOption"]'), INCOMPLETE],
    ["item base through an alias", press("base"), INCOMPLETE, "const base = uiItemBases.accountRow;"],
    ["forwarded scope as a native testID", press("testIDScope"), INCOMPLETE],
  ];

  for (const [name, jsx, expected, declarations] of SCENARIOS) {
    test(name, () => {
      const run = validateFixture(jsx, declarations);

      assert.notEqual(run.status, 0, run.output);
      assert.match(run.failures, expected);
      assert.doesNotMatch(run.failures, SENSITIVE);
    });
  }
});

describe("positive scenarios pass the command", () => {
  const SCENARIOS = [
    ["registered static identifier", press("uiIds.fixture.save")],
    [
      "scope forwarded to a shared component",
      "<Row testIDScope={uiScopes.home.summary} save={save} />",
      'const Row = ({ testIDScope: scope, save: onSave }: any) => <Pressable onPress={onSave} testID={scope ? scopeTestId(scope, "retry") : undefined} />;',
    ],
    [
      "picker prefix forwarded to a shared component",
      "<Picker testIDPrefix={uiPickerPrefixes[0]} save={save} />",
      'const Picker = ({ testIDPrefix, save: onSave }: any) => <Pressable onPress={onSave} testID={testIDPrefix ? pickerTestId(testIDPrefix, "open") : undefined} />;',
    ],
    ["centralized scoped identifier", press('scopeTestId(uiScopes.home.summary, "retry")')],
    ["dynamic item identifier", press('itemTestId(uiItemBases.expenseRow, sessionInstanceKeys.keyFor("expense_row", "synthetic-row"))')],
    [
      "typed shared-component forwarding",
      "<Row testID={uiIds.fixture.save} save={save} />",
      "const Row = ({ testID, save: press }: { testID?: string; save: () => void }) => <Pressable onPress={press} testID={testID} />;",
    ],
    [
      "comments containing example identifiers",
      '<View>\n    {/* testID={uiIds.home.accounts} testID="vf.x.y" */}\n    <Text>x</Text>\n  </View>',
      "// testID={user.email} testID={uiIds.home.accounts}\n  /* testID={`vf.${user}`} */",
    ],
    ["harmless formatting differences", '<Pressable\n    onPress={save}\n    testID={\n      (\n        uiIds["fixture"].save\n      ) as string\n    }\n  />'],
    [
      "repeated rows with distinct instance keys",
      `<View>
    {rows.map((row: any) => <Pressable key={row.id} onPress={save} testID={itemTestId(uiItemBases.expenseRow, sessionInstanceKeys.keyFor("expense_row", row.id))} />)}
    {rows.map((row: any) => <Pressable key={row.id} onPress={save} testID={itemTestId(uiItemBases.expenseRow, sessionInstanceKeys.keyFor("expense_row", row.id, "pinned"))} />)}
  </View>`,
    ],
  ];

  for (const [name, jsx, declarations] of SCENARIOS) {
    test(name, () => {
      const run = validateFixture(jsx, declarations);

      assert.equal(run.status, 0, run.output);
      assert.match(run.output, /UI foundation validation: OK/);
    });
  }
});
