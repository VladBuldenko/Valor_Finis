// R-02: what happens to an open SelectField when its props change under it.
// Handlers are also called after they went stale: a tap can arrive while the
// sheet is still sliding away, and iOS keeps the closing sheet touchable.
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { createElement as h } from "react";

import { registerComponentLoader } from "../component-testing/register.ts";
import { act, allText, byTestID, hosts, one, press, render, rn, testIds, type Renderer } from "../component-testing/render.ts";
import { optionTestId, scopeTestId, uiScopes } from "../test-ids.ts";
import { sessionInstanceKeys } from "../testing/session-instance-keys.ts";

registerComponentLoader();

const { GraphiteProvider, SelectField } = await import("./index.ts");

const scope = uiScopes.gallery.selectCategory;
const trigger = scopeTestId(scope, "open");
const option = (key: string) => optionTestId(scope, sessionInstanceKeys.keyFor("select_option", key, scope));
const A = { key: "synthetic-a", label: "Alpha" };
const B = { key: "synthetic-b", label: "Beta" };
const C = { key: "synthetic-c", label: "Gamma" };

type Props = Partial<Parameters<typeof SelectField>[0]> & { language?: string };

async function mount(first: Props = {}) {
  const chosen: string[] = [];
  let props: Props = { value: A.key, options: [A, B, C], ...first };
  const element = () => {
    const { language, ...rest } = props;

    return h(GraphiteProvider, {
      language,
      children: h(SelectField, { label: "Category", onChange: (key: string) => void chosen.push(key), testIDScope: scope, value: null, options: [], ...rest }),
    });
  };
  const renderer: Renderer = await render(element());

  return {
    chosen,
    renderer,
    set: async (next: Props) => {
      props = { ...props, ...next };
      await act(async () => renderer.update(element()));
    },
    open: () => press(one(renderer, trigger)),
    isOpen: () => hosts(renderer, "rn-Modal").length === 1,
    state: () => one(renderer, trigger).props.accessibilityState,
    shown: () => one(renderer, trigger).props.accessibilityValue.text,
    handler: (key: string) => one(renderer, option(key)).props.onPress as () => void,
  };
}

const call = (...handlers: (() => void)[]) => act(async () => handlers.forEach((handler) => handler()));

beforeEach(() => {
  rn()?.dismissals.splice(0);
});

describe("SelectField lifecycle (R-02)", () => {
  it("reports a normal choice exactly once and closes", async () => {
    const field = await mount();

    await field.open();
    await press(one(field.renderer, option(B.key)));
    assert.deepEqual(field.chosen, [B.key]);
    assert.equal(field.isOpen(), false);
  });

  it("reports nothing when cancelled by button, backdrop, Android back or the escape gesture", async () => {
    const field = await mount();

    for (const cancel of [
      () => one(field.renderer, scopeTestId(scope, "close")).props.onPress(),
      () => one(field.renderer, scopeTestId(scope, "backdrop")).props.onPress(),
      () => hosts(field.renderer, "rn-Modal")[0].props.onRequestClose(),
      () => one(field.renderer, scopeTestId(scope, "sheet")).props.onAccessibilityEscape(),
    ]) {
      await field.open();
      assert.equal(field.isOpen(), true);
      await call(cancel);
      assert.equal(field.isOpen(), false);
    }

    assert.deepEqual(field.chosen, []);
  });

  it("does not open while disabled", async () => {
    const field = await mount({ disabled: true });

    await field.open();
    // The native control blocks the press; a handler from an earlier render must not get around it.
    await call(one(field.renderer, trigger).props.onPress);
    assert.equal(field.isOpen(), false);
    assert.equal(field.state().disabled, true);
  });

  it("closes when it becomes disabled, keeps the value and ignores a tap that is already on its way", async () => {
    const field = await mount();

    await field.open();
    const late = field.handler(B.key);

    await field.set({ disabled: true });
    assert.equal(field.isOpen(), false);
    assert.deepEqual(field.state(), { disabled: true, expanded: false });
    await call(late);
    assert.deepEqual(field.chosen, []);
    assert.equal(field.shown(), "Alpha");
  });

  it("does not open by itself when it is enabled again, and then works normally", async () => {
    const field = await mount();

    await field.open();
    await field.set({ disabled: true });
    await field.set({ disabled: false });
    assert.equal(field.isOpen(), false);
    assert.deepEqual(field.chosen, []);
    await field.open();
    await press(one(field.renderer, option(C.key)));
    assert.deepEqual(field.chosen, [C.key]);
  });

  it("offers no choice while loading and accepts none from before", async () => {
    const field = await mount();

    await field.open();
    const late = field.handler(B.key);

    await field.set({ loading: true });
    assert.equal(byTestID(field.renderer, option(B.key)).length, 0);
    assert.match(allText(field.renderer), /Loading/);
    await call(late);
    assert.deepEqual(field.chosen, []);
    await field.set({ loading: false });
    await press(one(field.renderer, option(B.key)));
    assert.deepEqual(field.chosen, [B.key]);
  });

  it("does not report an option that was removed, and never picks another one instead", async () => {
    const field = await mount({ value: B.key });

    await field.open();
    const late = field.handler(B.key);

    await field.set({ options: [A, C] });
    await call(late);
    assert.deepEqual(field.chosen, []);
    assert.equal(field.shown(), "Select");
    await field.set({ options: [] });
    assert.match(allText(field.renderer), /No options/);
    await call(late);
    assert.deepEqual(field.chosen, []);
  });

  it("keeps ids and meaning when the options are reordered", async () => {
    const field = await mount();

    await field.open();
    const before = testIds(field.renderer).filter((id) => id.includes(".option.")).sort();

    await field.set({ options: [C, B, A] });
    assert.deepEqual(testIds(field.renderer).filter((id) => id.includes(".option.")).sort(), before);
    await press(one(field.renderer, option(B.key)));
    assert.deepEqual(field.chosen, [B.key]);
  });

  it("follows a value, an error and a language that change while it is open", async () => {
    const field = await mount();

    await field.open();
    await field.set({ value: C.key, error: "Synthetic problem." });
    assert.deepEqual(one(field.renderer, option(C.key)).props.accessibilityState, { selected: true });
    assert.deepEqual(one(field.renderer, option(A.key)).props.accessibilityState, { selected: false });
    assert.equal(one(field.renderer, trigger).props.accessibilityHint, "Synthetic problem.");
    const ids = testIds(field.renderer);

    await field.set({ language: "de" });
    assert.equal(field.isOpen(), true);
    assert.deepEqual(testIds(field.renderer), ids);
    assert.deepEqual(field.chosen, []);
  });

  it("reports one choice for a double tap, on one option or on two", async () => {
    for (const second of [B.key, C.key]) {
      const field = await mount();

      await field.open();
      await call(field.handler(B.key), field.handler(second));
      assert.deepEqual(field.chosen, [B.key], second);
    }
  });

  it("ignores a second tap that lands while the sheet is sliding away", async () => {
    const field = await mount();

    await field.open();
    const late = field.handler(C.key);

    await press(one(field.renderer, option(B.key)));
    await call(late);
    assert.deepEqual(field.chosen, [B.key]);
  });

  it("does nothing after it was unmounted", async () => {
    const field = await mount();

    await field.open();
    const late = field.handler(B.key);

    await act(async () => field.renderer.unmount());
    await call(late);
    assert.deepEqual(field.chosen, []);
  });

  it("uses the parent's latest callback", async () => {
    const field = await mount();
    const other: string[] = [];

    await field.open();
    const early = field.handler(B.key);

    await field.set({ onChange: (key: string) => void other.push(key) });
    await call(early);
    assert.deepEqual([field.chosen, other], [[], [B.key]]);
  });

  it("shows no spinner under reduced motion", async () => {
    rn().reduceMotion = true;
    const field = await mount({ loading: true });

    await field.open();
    assert.equal(hosts(field.renderer, "rn-ActivityIndicator").length, 0);
    assert.match(allText(field.renderer), /Loading/);
    rn().reduceMotion = false;
  });
});
