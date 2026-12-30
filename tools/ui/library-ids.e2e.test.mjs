// R-04, end to end: the real validator command must reject a library component
// whose child controls would have no identifier, or the same one as another.
// Runs in a temporary copy (the gallery included); the working tree is not written.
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
  copy = mkdtempSync(join(tmpdir(), "vf-ui-library-"));

  for (const path of ["docs", "tools/ui", "apps/mobile/src", "apps/mobile/app", "apps/mobile/gallery", "apps/mobile/package.json"]) {
    cpSync(join(ROOT, path), join(copy, path), { recursive: true, filter: (from) => !/(^|\/)(node_modules|\.expo|dist)$/.test(from) });
  }

  symlinkSync(join(ROOT, "apps/mobile/node_modules"), join(copy, "apps/mobile/node_modules"), "dir");

  // Ids and scopes that nothing uses, so fixtures can place them. Copy only.
  const registry = join(copy, "apps/mobile/src/ui/test-ids.ts");
  const source = readFileSync(registry, "utf8");
  const patched = source
    .replace("export const uiIds = {", 'export const uiIds = {\n  fixture: { amount: "vf.fixture.amount", limit: "vf.fixture.limit" },')
    .replace("export const uiScopes = {", 'export const uiScopes = {\n  fixture: { amount: "vf.fixture.amount_actions", limit: "vf.fixture.limit_actions" },');

  assert.equal(patched.match(/vf\.fixture/g)?.length, 4);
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

const LIBRARY = 'import { AmountField, BottomSheet, Button, Card, ConfirmDialog, EmptyState, ErrorState, FinancialWidget, IconButton, LoadingState, ScreenContainer, SelectField, TextField } from "../../ui/components";';

function validateFixture(jsx, declarations = "", library = LIBRARY) {
  const file = join(copy, "apps/mobile/src/features/zz-fixture/zz-fixture.tsx");

  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `import { memo } from "react";
${library}
import { optionTestId, scopeTestId, uiIds, uiItemBases, uiScopes } from "../../ui/test-ids";

export function Fixture({ go, condition, user, props, field, testID, testIDScope }: any) {
  ${declarations}
  return ${jsx};
}
`);

  try {
    return validate();
  } finally {
    rmSync(dirname(file), { recursive: true, force: true });
  }
}

const amount = (ids, tag = "AmountField") => `<${tag} currency="EUR" label="x" onChangeText={go} value="" ${ids} />`;
const ID = "testID={uiIds.fixture.amount}";
const SCOPE = "testIDScope={uiScopes.fixture.amount}";
const both = (...elements) => `<>${elements.join("\n")}</>`;
const NO_SCOPE = /AmountField in Fixture has no testIDScope/;
const SENSITIVE = /user\.|email|person|example\.invalid/;

test("the untouched copy, with the gallery, passes", () => {
  const run = validate();

  assert.equal(run.status, 0, run.output);
});

describe("the reviewer's case: the gallery's own AmountField loses its scope", () => {
  test("fails the command", () => {
    const file = join(copy, "apps/mobile/gallery/sections/inputs.tsx");
    const source = readFileSync(file, "utf8");
    const broken = source.replace(/\n\s*testIDScope=\{uiScopes\.gallery\.amountClear\}/, "");

    assert.notEqual(broken, source);
    writeFileSync(file, broken);

    try {
      const run = validate();

      assert.notEqual(run.status, 0, run.output);
      assert.match(run.failures, /gallery\/sections\/inputs\.tsx: AmountField in AmountFields has no testIDScope/);
    } finally {
      writeFileSync(file, source);
    }
  });
});

describe("AmountField: wrong identifiers fail the command", () => {
  const SCENARIOS = [
    ["no identifiers", amount(""), /AmountField in Fixture has no testID/],
    ["only testID", amount(ID), NO_SCOPE],
    ["only testIDScope", amount(SCOPE), /AmountField in Fixture has no testID/],
    ["undefined scope", amount(`${ID} testIDScope={undefined}`), NO_SCOPE],
    ["scope that is not always there", amount(`${ID} testIDScope={condition ? uiScopes.fixture.amount : undefined}`), /AmountField in Fixture does not always have a testIDScope/],
    ["conditional testID", amount(`testID={condition ? uiIds.fixture.amount : undefined} ${SCOPE}`), /does not always have a testID/],
    ["scope written by hand", amount(`${ID} testIDScope="vf.fixture.amount_actions"`), /raw-literal in testIDScope/],
    ["testID written by hand", amount(`testID="vf.fixture.amount" ${SCOPE}`), /raw-literal in testID/],
    ["a complete id instead of a scope", amount(`${ID} testIDScope={uiIds.fixture.limit}`), /wrong-identifier-role in testIDScope/],
    ["an item base instead of a scope", amount(`${ID} testIDScope={uiItemBases.expenseRow}`), /wrong-identifier-role in testIDScope/],
    ["a scope instead of a complete id", amount(`testID={uiScopes.fixture.amount} ${SCOPE}`), /incomplete-identifier in testID/],
    ["personal data as a scope", amount(`${ID} testIDScope={user.email}`), /unapproved-source in testIDScope/],
    ["a spread instead of written ids", amount("{...props}"), /AmountField in Fixture has no testID/],
    ["renamed import", amount(ID, "Money"), NO_SCOPE, "", 'import { AmountField as Money } from "../../ui/components";'],
    ["namespace import", amount(ID, "UI.AmountField"), NO_SCOPE, "", 'import * as UI from "../../ui/components";'],
    ["import from the component's own file", amount(ID), NO_SCOPE, "", 'import { AmountField } from "../../ui/components/inputs/amount-field.tsx";'],
    ["local alias", amount(ID, "Local"), NO_SCOPE, "const Local = AmountField;"],
    ["alias of an alias, destructured from a namespace", amount(ID, "Twice"), NO_SCOPE, "const { AmountField: Once } = UI;\n  const Twice = Once;", 'import * as UI from "../../ui/components";'],
    ["component chosen by a condition", amount(ID, "Chosen"), NO_SCOPE, "const Chosen = condition ? TextField : AmountField;"],
    ["memoized alias", amount(ID, "Memo"), NO_SCOPE, "const Memo = memo(AmountField);"],
    ["two fields with one testID", both(amount(`${ID} ${SCOPE}`), amount(`${ID} testIDScope={uiScopes.fixture.limit}`)), /uiIds\.fixture\.amount is placed on 2 elements/],
    ["two fields with one scope", both(amount(`${ID} ${SCOPE}`), amount(`testID={uiIds.fixture.limit} ${SCOPE}`)), /uiScopes\.fixture\.amount\.clear is placed on 2 elements/],
    ["one scope, once through an alias", both(amount(`${ID} ${SCOPE}`), amount("testID={uiIds.fixture.limit} testIDScope={scope}")), /uiScopes\.fixture\.amount\.clear is placed on 2 elements/, "const scope = uiScopes.fixture.amount;"],
    ["a button that takes the Clear button's id", both(amount(`${ID} ${SCOPE}`), '<Button label="x" onPress={go} testID={scopeTestId(uiScopes.fixture.amount, "clear")} />'), /uiScopes\.fixture\.amount\.clear is placed on 2 elements/],
  ];

  for (const [name, jsx, expected, declarations, library] of SCENARIOS) {
    test(name, () => {
      const run = validateFixture(jsx, declarations, library);

      assert.notEqual(run.status, 0, run.output);
      assert.match(run.failures, expected);
      assert.doesNotMatch(run.failures, SENSITIVE);
    });
  }
});

describe("other components with buttons of their own fail without a scope", () => {
  const SCENARIOS = [
    ["SelectField", "<SelectField label='x' onChange={go} options={[]} value={null} />"],
    ["FinancialWidget", "<FinancialWidget icon='goal' title='x' />"],
    ["BottomSheet", "<BottomSheet onClose={go} title='x' visible>{null}</BottomSheet>"],
    ["ConfirmDialog", "<ConfirmDialog confirmLabel='x' onCancel={go} onConfirm={go} title='x' visible />"],
    ["ErrorState", "<ErrorState onRetry={go} />"],
    ["ErrorState", "<ErrorState action={{ label: 'x', onPress: go }} />"],
    ["EmptyState", "<EmptyState action={{ label: 'x', onPress: go }} icon='goal' title='x' />"],
    ["EmptyState", "<EmptyState icon='goal' secondaryAction={{ label: 'x', onPress: go }} title='x' />"],
    ["ScreenContainer", "<ScreenContainer onRefresh={go}>{null}</ScreenContainer>"],
  ];

  for (const [element, jsx] of SCENARIOS) {
    test(jsx.slice(0, 60), () => {
      const run = validateFixture(jsx);

      assert.notEqual(run.status, 0, run.output);
      assert.match(run.failures, new RegExp(`${element} in Fixture has no testIDScope`));
    });
  }

  test("a select and a sheet that share one scope", () => {
    const run = validateFixture(both(
      `<SelectField label="x" onChange={go} options={[]} value={null} ${SCOPE} />`,
      `<BottomSheet onClose={go} title="x" visible ${SCOPE}>{null}</BottomSheet>`,
    ));

    assert.notEqual(run.status, 0, run.output);
    assert.match(run.failures, /uiScopes\.fixture\.amount\.close is placed on 2 elements/);
  });
});

describe("correct use passes the command", () => {
  const SCENARIOS = [
    ["both identifiers", amount(`${ID} ${SCOPE}`)],
    ["two fields with their own identifiers", both(amount(`${ID} ${SCOPE}`), amount("testID={uiIds.fixture.limit} testIDScope={uiScopes.fixture.limit}"))],
    ["one of two registered scopes", amount(`${ID} testIDScope={condition ? uiScopes.fixture.amount : uiScopes.fixture.limit}`)],
    ["renamed import", amount(`${ID} ${SCOPE}`, "Money"), "", 'import { AmountField as Money } from "../../ui/components";'],
    ["local alias", amount(`${ID} ${SCOPE}`, "Local"), "const Local = AmountField;"],
    ["both forwarded by a shared component", amount("testID={testID} testIDScope={testIDScope}")],
    ["states of one section share its scope", both(`<LoadingState ${SCOPE} />`, `<ErrorState onRetry={go} ${SCOPE} />`, `<EmptyState action={{ label: "x", onPress: go }} icon="goal" title="x" ${SCOPE} />`)],
    ["an empty state and a page without controls", both('<EmptyState icon="goal" title="x" />', "<ScreenContainer>{null}</ScreenContainer>")],
    ["a feature's own component of the same name", "<AmountField />", "", 'import { AmountField } from "./own-amount-field";'],
  ];

  for (const [name, jsx, declarations, library] of SCENARIOS) {
    test(name, () => {
      const run = validateFixture(jsx, declarations, library);

      assert.equal(run.status, 0, run.output);
    });
  }
});
