// R-04 on the rendered side: every control inside a library component has an id
// that is there, unique and stable; and the validator's table of the ids a
// component builds is what the component really renders.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createElement as h, type ReactElement } from "react";

import { registerComponentLoader } from "../component-testing/register.ts";
import { act, byTestID, hosts, one, press, render, testIds, type Renderer } from "../component-testing/render.ts";
import { scopeTestId, uiIds, uiScopes, type TestIdScope } from "../test-ids.ts";

registerComponentLoader();

const {
  AmountField, BottomSheet, ConfirmDialog, EmptyState, ErrorState, FinancialWidget, GraphiteProvider, LoadingState, ScreenContainer, SelectField,
} = await import("./index.ts");
const { LIBRARY } = (await import(new URL("../../../../../tools/ui/scan.mjs", import.meta.url).href)) as {
  LIBRARY: Record<string, { ids: string[]; parts?: Record<string, true | string> }>;
};

const g = uiScopes.gallery;
const noop = () => {};
const clear = scopeTestId(g.amountClear, "clear");

type AmountProps = Parameters<typeof AmountField>[0];
const amount = (props: Partial<AmountProps> = {}) =>
  h(AmountField, { label: "Amount", currency: "EUR", value: "", onChangeText: noop, testID: uiIds.gallery.amount, testIDScope: g.amountClear, ...props });

// Controls without an id. A backdrop is not a control for assistive technology,
// but it has an id as well, so there is no exception.
const nameless = (renderer: Renderer) => hosts(renderer).filter((node) => (node.props.onPress || node.props.onChangeText || node.props.onRefresh) && !node.props.testID).length;

describe("AmountField identifiers (R-04)", () => {
  it("names the input and the Clear button through filling, clearing and refilling", async () => {
    let value = "";
    const element = () => amount({ value, onChangeText: (text) => { value = text; } });
    const renderer = await render(element());
    const step = async (next: string, cleared: number) => {
      value = next;
      await act(async () => renderer.update(element()));
      assert.equal(byTestID(renderer, uiIds.gallery.amount).length, 1);
      assert.equal(byTestID(renderer, clear).length, cleared, `"${next}"`);
      assert.equal(nameless(renderer), 0);
    };

    await step("", 0);
    await step("12", 1);
    await step("12,50", 1);
    await press(one(renderer, clear));
    assert.equal(value, "");
    await step(value, 0);
    await step("7", 1);
  });

  it("keeps the ids through language, amount and order, and apart between two fields", async () => {
    const second = { key: "b", testID: uiIds.gallery.textPlain, testIDScope: g.sheet };
    const pair = (language: string, value: string, reversed: boolean) => {
      const fields = [amount({ key: "a", value } as Partial<AmountProps>), amount({ ...second, value } as Partial<AmountProps>)];

      return h(GraphiteProvider, { language, children: h("x", null, ...(reversed ? fields.reverse() : fields)) });
    };
    const renderer = await render(pair("en", "1", false));
    const ids = testIds(renderer).sort();

    assert.equal(ids.length, 4);
    assert.equal(new Set(ids).size, 4);

    for (const [language, value, reversed] of [["de", "1", false], ["uk", "987654.32", false], ["ru", "2", true], ["en", "2", false]] as const) {
      await act(async () => renderer.update(pair(language, value, reversed)));
      assert.deepEqual(testIds(renderer).sort(), ids);
    }

    assert.doesNotMatch(ids.join(), /\d/);
  });

  it("offers no Clear button while disabled or read only, and ignores a tap from before", async () => {
    for (const state of [{ disabled: true }, { readOnly: true }]) {
      const changes: string[] = [];
      const props = { value: "5", onChangeText: (text: string) => void changes.push(text) };
      const renderer = await render(amount(props));
      const late = one(renderer, clear).props.onPress;

      await act(async () => renderer.update(amount({ ...props, ...state })));
      assert.equal(byTestID(renderer, clear).length, 0);
      assert.equal(byTestID(renderer, uiIds.gallery.amount).length, 1);
      await act(async () => late());
      assert.deepEqual(changes, []);
    }
  });
});

describe("the validator's table of built ids matches the components", () => {
  const action = { label: "x", onPress: noop };
  const options = [{ key: "a", label: "A" }];
  const base = { title: "x", testIDScope: g.goalWidget };
  // Every state that shows a different set of ids.
  const elements: Record<string, ((scope: TestIdScope) => ReactElement)[]> = {
    AmountField: [(testIDScope) => amount({ value: "5", testIDScope })],
    SelectField: [
      (testIDScope) => h(SelectField, { label: "x", value: null, options, onChange: noop, testIDScope }),
      (testIDScope) => h(SelectField, { label: "x", value: null, options, loading: true, onChange: noop, testIDScope }),
    ],
    FinancialWidget: (["loading", "error", "empty"] as const).map((state) => (testIDScope: TestIdScope) => h(FinancialWidget, { ...base, icon: "goal", state, onRetry: noop, testIDScope })),
    BottomSheet: [(testIDScope) => h(BottomSheet, { visible: true, title: "x", onClose: noop, children: null, testIDScope })],
    ConfirmDialog: [(testIDScope) => h(ConfirmDialog, { visible: true, title: "x", confirmLabel: "x", onConfirm: noop, onCancel: noop, testIDScope })],
    LoadingState: [(testIDScope) => h(LoadingState, { testIDScope })],
    EmptyState: [(testIDScope) => h(EmptyState, { icon: "goal", title: "x", action, secondaryAction: action, testIDScope })],
    ErrorState: [(testIDScope) => h(ErrorState, { onRetry: noop, action, testIDScope })],
    ScreenContainer: [(testIDScope) => h(ScreenContainer, { children: null, onRefresh: noop, testIDScope })],
  };

  it("covers every component that builds ids", () => {
    assert.deepEqual(Object.keys(LIBRARY).filter((name) => LIBRARY[name].parts).sort(), Object.keys(elements).sort());
  });

  for (const [name, states] of Object.entries(elements)) {
    it(name, async () => {
      const scope = g.goalWidget;
      const built = new Set<string>();

      for (const state of states) {
        const renderer = await render(state(scope));

        if (name === "SelectField") await press(one(renderer, scopeTestId(scope, "open")));

        assert.equal(nameless(renderer), 0);
        const ids = testIds(renderer);

        assert.equal(new Set(ids).size, ids.length);
        ids.filter((id) => id.startsWith(`${scope}.`) && !id.includes(".option.")).forEach((id) => built.add(id.slice(scope.length + 1)));
      }

      assert.deepEqual([...built].sort(), Object.keys(LIBRARY[name].parts ?? {}).sort());
    });
  }
});

// Checked by tsc, not run: a composite component without its ids does not compile,
// also through createElement, a spread or a re-export, which the validator cannot see.
export const typeContract = () => {
  const field = { label: "x", currency: "EUR", value: "", onChangeText: noop };
  const overlay = { visible: true, title: "x" };

  return [
    // @ts-expect-error no ids at all
    h(AmountField, field),
    // @ts-expect-error the Clear button would have no id
    h(AmountField, { ...field, testID: uiIds.gallery.amount }),
    // @ts-expect-error a scope written by hand
    h(AmountField, { ...field, testID: uiIds.gallery.amount, testIDScope: "vf.some.scope" }),
    // @ts-expect-error a complete id is not a scope
    h(AmountField, { ...field, testID: uiIds.gallery.amount, testIDScope: uiIds.gallery.amount }),
    // @ts-expect-error
    h(SelectField, { label: "x", value: null, options: [], onChange: noop }),
    // @ts-expect-error
    h(FinancialWidget, { title: "x", icon: "goal" }),
    // @ts-expect-error
    h(BottomSheet, { ...overlay, onClose: noop, children: null }),
    // @ts-expect-error
    h(ConfirmDialog, { ...overlay, confirmLabel: "x", onConfirm: noop, onCancel: noop }),
    // @ts-expect-error
    h(ErrorState, { onRetry: noop }),
    // @ts-expect-error
    h(EmptyState, { icon: "goal", title: "x", action: { label: "x", onPress: noop } }),
    // @ts-expect-error
    h(ScreenContainer, { children: null, onRefresh: noop }),
    h(ErrorState, {}),
    h(EmptyState, { icon: "goal", title: "x" }),
    h(ScreenContainer, { children: null }),
  ];
};
