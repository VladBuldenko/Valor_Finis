// R-07 and the confirm contract: where screen-reader focus is sent when overlays
// close, reopen and compete, and when a confirm button may be used again. The
// native layer is mocked: this proves what is requested and when, not what
// VoiceOver or TalkBack then does.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { createElement as h, createRef, useState, type RefObject } from "react";

import { registerComponentLoader } from "../component-testing/register.ts";
import { act, hosts, one, press, render, rn, type Renderer } from "../component-testing/render.ts";
import { scopeTestId, uiScopes } from "../test-ids.ts";
import type { ViewRef } from "./hooks/refs.ts";

registerComponentLoader();

const { AppText, BottomSheet, ConfirmDialog, FinancialWidget, SelectField } = await import("./index.ts");
const { Platform: mockedPlatform } = (await import("react-native")) as unknown as { Platform: { OS: string } };

const g = uiScopes.gallery;
const noop = () => {};
// The mock hands every ref { hostType }; tag them to tell the targets apart.
const target = (name: string): RefObject<ViewRef | null> => ({ current: { name } as unknown as ViewRef });
const focused = () => rn().focused.map((entry) => (entry.handle as { name?: string }).name).filter(Boolean);
const dismissed = () => act(async () => rn().dismissals.splice(0).forEach((run) => run()));
const pass = (ms: number) => act(async () => mock.timers.tick(ms));
const sheet = (name: string, visible: boolean, returnTo: RefObject<ViewRef | null>, scope: Parameters<typeof scopeTestId>[0] = g.sheet) =>
  h(BottomSheet, { key: name, visible, title: name, onClose: noop, returnFocusRef: returnTo, testIDScope: scope, children: h(AppText, { children: name }) });

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  rn()?.focused.splice(0);
  rn()?.dismissals.splice(0);
  mockedPlatform.OS = "ios";
});

afterEach(() => {
  mock.timers.reset();
  mockedPlatform.OS = "ios";
});

describe("focus after an overlay closes (R-07)", () => {
  const first = target("first");
  const second = target("second");
  const update = (renderer: Renderer, ...children: ReturnType<typeof h>[]) => act(async () => renderer.update(h("x", null, ...children)));

  it("returns when iOS reports that the sheet is gone, once, without waiting for a guessed time", async () => {
    const renderer = await render(h("x", null, sheet("a", true, first)));

    await update(renderer, sheet("a", false, first));
    assert.deepEqual(focused(), []);
    await dismissed();
    assert.deepEqual(focused(), ["first"]);
    await pass(5000);
    assert.deepEqual(focused(), ["first"]);
  });

  it("still returns on Android and when the event never comes", async () => {
    for (const platform of ["android", "ios"]) {
      mockedPlatform.OS = platform;
      rn().focused.splice(0);
      const renderer = await render(h("x", null, sheet("a", true, first)));

      await update(renderer, sheet("a", false, first));
      await pass(5000);
      assert.deepEqual(focused(), ["first"], platform);
    }
  });

  it("does not pull focus out of an overlay that opened in the meantime", async () => {
    const renderer = await render(h("x", null, sheet("a", true, first), sheet("b", false, second, g.dialog)));

    await update(renderer, sheet("a", false, first), sheet("b", false, second, g.dialog));
    await update(renderer, sheet("a", false, first), sheet("b", true, second, g.dialog));
    await dismissed();
    await pass(5000);
    assert.deepEqual(focused(), []);
    await update(renderer, sheet("a", false, first), sheet("b", false, second, g.dialog));
    await dismissed();
    await pass(5000);
    assert.deepEqual(focused(), ["second"]);
  });

  it("does not pull it out when one overlay replaces another in the same update, in either order", async () => {
    for (const reversed of [false, true]) {
      rn().focused.splice(0);
      const pair = (a: boolean, b: boolean) => {
        const both = [sheet("a", a, first), sheet("b", b, second, g.dialog)];

        return reversed ? both.reverse() : both;
      };
      const renderer = await render(h("x", null, ...pair(true, false)));

      await update(renderer, ...pair(false, true));
      await dismissed();
      await pass(5000);
      assert.deepEqual(focused(), [], `reversed ${reversed}`);
      await act(async () => renderer.unmount());
    }
  });

  it("does not return while the same overlay was opened again", async () => {
    const renderer = await render(h("x", null, sheet("a", true, first)));

    await update(renderer, sheet("a", false, first));
    await update(renderer, sheet("a", true, first));
    await dismissed();
    await pass(5000);
    assert.deepEqual(focused(), []);
  });

  it("returns into the outer sheet when an inner one closes", async () => {
    const nested = (open: boolean) => [sheet("outer", true, first), sheet("inner", open, second, g.dialog)];
    const renderer = await render(h("x", null, ...nested(false)));

    await update(renderer, ...nested(true));
    await update(renderer, ...nested(false));
    await dismissed();
    assert.deepEqual(focused(), ["second"]);
  });

  it("asks for nothing when the opener is gone, missing, or the overlay is unmounted", async () => {
    const gone = { current: first.current };
    const renderer = await render(h("x", null, sheet("a", true, gone)));

    await update(renderer, sheet("a", false, gone));
    gone.current = null;
    await dismissed();
    await pass(5000);

    const other = await render(h("x", null, sheet("a", true, first)));

    await update(other, sheet("a", false, first));
    await act(async () => other.unmount());
    await dismissed();
    await pass(5000);
    assert.deepEqual(focused(), []);
  });

  it("follows an opener that was replaced while the overlay was open", async () => {
    const renderer = await render(h("x", null, sheet("a", true, first)));

    await update(renderer, sheet("a", false, second));
    await dismissed();
    assert.deepEqual(focused(), ["second"]);
  });

  it("works for ConfirmDialog and SelectField as well", async () => {
    const dialog = (visible: boolean) => h(ConfirmDialog, { visible, title: "T", confirmLabel: "Yes", onConfirm: noop, onCancel: noop, returnFocusRef: first, testIDScope: g.dialog });
    const renderer = await render(h("x", null, dialog(true)));

    await update(renderer, dialog(false));
    await dismissed();
    assert.deepEqual(focused(), ["first"]);

    const field = await render(h(SelectField, { label: "L", value: null, options: [{ key: "a", label: "A" }], onChange: noop, testIDScope: g.selectCategory }));

    await press(one(field, scopeTestId(g.selectCategory, "open")));
    rn().focused.splice(0);
    await press(one(field, scopeTestId(g.selectCategory, "close")));
    await dismissed();
    assert.equal(rn().focused.length, 1);
  });

  it("lets a widget hand out all three of its buttons as openers", async () => {
    const refs = [createRef<ViewRef>(), createRef<ViewRef>(), createRef<ViewRef>()];
    const props = { title: "W", icon: "goal", testIDScope: g.goalWidget, detailsRef: refs[0], assistantRef: refs[1], moreRef: refs[2] } as Parameters<typeof FinancialWidget>[0];

    await render(h(FinancialWidget, props));
    assert.deepEqual(refs.map((ref) => ref.current !== null), [true, true, true]);
  });
});

describe("ConfirmDialog: when it may be confirmed again", () => {
  const confirmId = scopeTestId(g.dialog, "confirm");
  const dialog = (props: Record<string, unknown>) =>
    h(ConfirmDialog, { visible: true, title: "Delete?", confirmLabel: "Delete", onConfirm: noop, onCancel: noop, testIDScope: g.dialog, ...props } as Parameters<typeof ConfirmDialog>[0]);
  const flush = () => act(async () => {});

  it("can be retried after an asynchronous failure even if `loading` never changed", async () => {
    let attempts = 0;
    let fail: () => void = noop;
    const onConfirm = () => {
      attempts += 1;

      // The owner handles its own error; the dialog only needs to know it ended.
      return new Promise<void>((_, reject) => { fail = () => reject(new Error("synthetic")); }).catch(noop);
    };
    const renderer = await render(dialog({ onConfirm }));

    await press(one(renderer, confirmId));
    await press(one(renderer, confirmId));
    assert.equal(attempts, 1, "still running");
    await act(async () => fail());
    await press(one(renderer, confirmId));
    assert.equal(attempts, 2);
  });

  it("can be retried at once when the owner says that nothing was started", async () => {
    let attempts = 0;
    const renderer = await render(dialog({ onConfirm: () => { attempts += 1; return false; } }));

    await press(one(renderer, confirmId));
    await flush();
    await press(one(renderer, confirmId));
    assert.equal(attempts, 2);
  });

  it("does not stay locked after onConfirm throws, and does not swallow the error", async () => {
    let attempts = 0;
    const renderer = await render(dialog({ onConfirm: () => { attempts += 1; throw new Error("synthetic"); } }));

    for (let round = 1; round <= 2; round += 1) {
      assert.throws(() => one(renderer, confirmId).props.onPress(), /synthetic/);
      assert.equal(attempts, round);
    }
  });

  // Until 002B this test confirmed the same unfinished operation a second time
  // after a reopen, which was the defect (R-12). A second run now needs another
  // operation; confirm-dialog.test.ts covers the rest.
  it("a late answer to an earlier confirm does not unlock the one that is running", async () => {
    let attempts = 0;
    const finish: (() => void)[] = [];
    const onConfirm = () => {
      attempts += 1;

      return new Promise<void>((resolve) => { finish.push(resolve); });
    };
    const open = (operationKey: string, visible = true) => dialog({ onConfirm, operationKey, visible });
    const renderer = await render(open("a"));

    await press(one(renderer, confirmId));
    await act(async () => renderer.update(open("a", false)));
    await act(async () => renderer.update(open("a")));
    await act(async () => one(renderer, confirmId).props.onPress());
    assert.equal(attempts, 1, "the same operation is still running");

    await act(async () => renderer.update(open("b")));
    await press(one(renderer, confirmId));
    assert.equal(attempts, 2);
    await act(async () => finish[0]());
    await act(async () => one(renderer, confirmId).props.onPress());
    assert.equal(attempts, 2, "the answer belonged to the other one");
  });

  it("ignores taps that land while it is fading out", async () => {
    const seen: string[] = [];
    const Owner = () => {
      const [visible, setVisible] = useState(true);

      return dialog({ visible, onConfirm: () => { seen.push("confirm"); setVisible(false); }, onCancel: () => { seen.push("cancel"); setVisible(false); } });
    };

    for (const part of ["confirm", "cancel"] as const) {
      seen.splice(0);
      const renderer = await render(h(Owner));
      const late = [one(renderer, confirmId).props.onPress, one(renderer, scopeTestId(g.dialog, "cancel")).props.onPress, hosts(renderer, "rn-Modal")[0].props.onRequestClose] as (() => void)[];

      await press(one(renderer, scopeTestId(g.dialog, part)));
      await act(async () => late.forEach((handler) => handler()));
      assert.deepEqual(seen, [part]);
    }
  });

  it("does not confirm from a handler that was taken before it became disabled or busy", async () => {
    for (const change of [{ disabled: true }, { loading: true }]) {
      let attempts = 0;
      const onConfirm = () => { attempts += 1; };
      const renderer = await render(dialog({ onConfirm }));
      const late = one(renderer, confirmId).props.onPress;

      await act(async () => renderer.update(dialog({ onConfirm, ...change })));
      await act(async () => late());
      assert.equal(attempts, 0, JSON.stringify(change));
    }
  });

  it("asks for confirmation again each time it is opened", async () => {
    let attempts = 0;
    const onConfirm = () => { attempts += 1; };
    const renderer = await render(dialog({ onConfirm }));

    for (let round = 1; round <= 3; round += 1) {
      await press(one(renderer, confirmId));
      assert.equal(attempts, round);
      await act(async () => renderer.update(dialog({ onConfirm, visible: false })));
      await act(async () => renderer.update(dialog({ onConfirm, visible: true })));
    }
  });

  it("dismisses by the escape gesture, and by nothing while busy", async () => {
    let cancelled = 0;
    const onCancel = () => { cancelled += 1; };
    const escape = (renderer: Renderer) => act(async () => one(renderer, scopeTestId(g.dialog, "sheet")).props.onAccessibilityEscape());

    await escape(await render(dialog({ onCancel })));
    assert.equal(cancelled, 1);
    await escape(await render(dialog({ onCancel, loading: true })));
    assert.equal(cancelled, 1);
  });
});
