// R-11 and R-12: what ConfirmDialog does while a confirmation is running, how it
// ends, and what happens when its owner closes, reopens or unmounts it meanwhile.
// R-13: an event belongs to the opening it was made for, never to a later one.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h, useState } from "react";

import { registerComponentLoader } from "../component-testing/register.ts";
import { act, hosts, one, press, render, rn, type Renderer } from "../component-testing/render.ts";
import { scopeTestId, uiScopes } from "../test-ids.ts";

registerComponentLoader();

const { ConfirmDialog } = await import("./index.ts");

const scope = uiScopes.gallery.dialog;
const noop = () => {};

type Props = Parameters<typeof ConfirmDialog>[0];
const dialog = (props: Partial<Props>) =>
  h(ConfirmDialog, { visible: true, title: "Delete?", confirmLabel: "Delete", onConfirm: noop, onCancel: noop, testIDScope: scope, ...props } as Props);
const update = (renderer: Renderer, props: Partial<Props>) => act(async () => renderer.update(dialog(props)));

const confirmButton = (renderer: Renderer) => one(renderer, scopeTestId(scope, "confirm"));
const cancelButton = (renderer: Renderer) => one(renderer, scopeTestId(scope, "cancel"));
const androidBack = (renderer: Renderer) => act(async () => hosts(renderer, "rn-Modal")[0].props.onRequestClose());
const escape = (renderer: Renderer) => act(async () => one(renderer, scopeTestId(scope, "sheet")).props.onAccessibilityEscape());

// Promises the test settles itself, one per confirm.
function owner() {
  const runs: { resolve: () => void; reject: (error?: Error) => void }[] = [];
  const cancels: string[] = [];
  const errors: string[] = [];
  const onConfirm = () => {
    const promise = new Promise<void>((resolve, reject) => {
      runs.push({ resolve, reject: (error = new Error("synthetic")) => reject(error) });
    });

    promise.catch((error: Error) => errors.push(error.message));

    return promise;
  };

  return { runs, cancels, errors, props: { onConfirm, onCancel: () => { cancels.push("cancel"); } } };
}

const states = (renderer: Renderer) => ({
  confirm: confirmButton(renderer).props.accessibilityState,
  cancel: cancelButton(renderer).props.accessibilityState,
});
const IDLE = { confirm: { disabled: false, busy: false }, cancel: { disabled: false, busy: false } };
const BUSY = { confirm: { disabled: true, busy: true }, cancel: { disabled: true, busy: false } };

describe("a confirmation that returns a promise", () => {
  it("is busy, visibly and for assistive technology, until the promise resolves", async () => {
    const o = owner();
    const renderer = await render(dialog(o.props));

    assert.deepEqual(states(renderer), IDLE);
    assert.equal(hosts(renderer, "rn-ActivityIndicator").length, 0);
    await press(confirmButton(renderer));
    assert.deepEqual(states(renderer), BUSY);
    assert.equal(confirmButton(renderer).props.disabled, true);
    assert.equal(cancelButton(renderer).props.disabled, true);
    assert.equal(hosts(renderer, "rn-ActivityIndicator").length, 1);
    await act(async () => o.runs[0].resolve());
    assert.deepEqual(states(renderer), IDLE);
    assert.equal(hosts(renderer, "rn-ActivityIndicator").length, 0);
  });

  it("can be retried after a rejection, which stays the owner's and closes nothing", async () => {
    const o = owner();
    const renderer = await render(dialog(o.props));

    for (let round = 1; round <= 3; round += 1) {
      await press(confirmButton(renderer));
      assert.equal(o.runs.length, round);
      await act(async () => o.runs[round - 1].reject(new Error(`failed ${round}`)));
      assert.deepEqual(states(renderer), IDLE);
      assert.equal(o.errors.at(-1), `failed ${round}`);
    }

    assert.deepEqual(o.cancels, []);
    assert.equal(hosts(renderer, "rn-Modal").length, 1);
  });

  it("accepts one confirm per run: twice in a frame, from an old handler, or while busy", async () => {
    const o = owner();
    const renderer = await render(dialog(o.props));
    const old = confirmButton(renderer).props.onPress as () => void;

    await act(async () => { old(); old(); });
    await act(async () => old());
    await act(async () => confirmButton(renderer).props.onPress());
    assert.equal(o.runs.length, 1);
  });

  it("offers no way out that would look like a cancellation", async () => {
    const o = owner();
    const renderer = await render(dialog(o.props));
    const oldCancel = cancelButton(renderer).props.onPress as () => void;

    // In the same frame, before anything was drawn as busy.
    await act(async () => { confirmButton(renderer).props.onPress(); oldCancel(); });
    assert.deepEqual(o.cancels, [], "same frame");
    await press(cancelButton(renderer));
    await act(async () => cancelButton(renderer).props.onPress());
    await act(async () => oldCancel());
    assert.deepEqual(o.cancels, [], "Cancel");
    await androidBack(renderer);
    assert.deepEqual(o.cancels, [], "Android Back");
    await escape(renderer);
    assert.deepEqual(o.cancels, [], "accessibility escape");

    await act(async () => o.runs[0].reject());
    await press(cancelButton(renderer));
    await androidBack(renderer);
    await escape(renderer);
    assert.equal(o.cancels.length, 3, "all three work again afterwards");
  });

  it("is ended by its promise even if `loading` ends first, and by `loading` if that ends last", async () => {
    const o = owner();
    const renderer = await render(dialog(o.props));
    const again = async (expected: number, why: string) => {
      await act(async () => confirmButton(renderer).props.onPress());
      assert.equal(o.runs.length, expected, why);
    };

    await press(confirmButton(renderer));
    await update(renderer, { ...o.props, loading: true });
    await update(renderer, { ...o.props, loading: false });
    assert.deepEqual(states(renderer), BUSY);
    await again(1, "loading ended, the promise did not");
    await act(async () => cancelButton(renderer).props.onPress());
    assert.deepEqual(o.cancels, []);
    await act(async () => o.runs[0].resolve());
    await again(2, "both ended");

    await update(renderer, { ...o.props, loading: true });
    await act(async () => o.runs[1].resolve());
    assert.deepEqual(states(renderer), BUSY);
    await again(2, "the promise ended, loading did not");
    await update(renderer, { ...o.props, loading: false });
    await again(3, "both ended, the other way round");
  });

  it("stays confirmed-once when the owner closes as part of the work", async () => {
    let finish = noop;
    let attempts = 0;
    const Owner = () => {
      const [visible, setVisible] = useState(true);

      return dialog({
        visible,
        onConfirm: async () => {
          attempts += 1;
          await new Promise<void>((resolve) => { finish = resolve; });
          setVisible(false);
        },
      });
    };
    const renderer = await render(h(Owner));
    const late = confirmButton(renderer).props.onPress as () => void;

    await act(async () => late());
    await act(async () => { finish(); });
    assert.equal(hosts(renderer, "rn-Modal").length, 0);
    await act(async () => late());
    assert.equal(attempts, 1);
  });
});

describe("the owner closes, reopens or unmounts while a promise is pending", () => {
  it("the same operation, reopened, is still busy and is not sent again", async () => {
    for (const operationKey of [undefined, "a"]) {
      const o = owner();
      const renderer = await render(dialog({ ...o.props, operationKey }));

      await press(confirmButton(renderer));
      await update(renderer, { ...o.props, operationKey, visible: false });
      assert.deepEqual(o.cancels, [], "a forced close is not a cancellation");
      await update(renderer, { ...o.props, operationKey, visible: true });
      assert.deepEqual(states(renderer), BUSY);
      await act(async () => confirmButton(renderer).props.onPress());
      assert.equal(o.runs.length, 1);
      await act(async () => o.runs[0].reject());
      assert.deepEqual(states(renderer), IDLE);
      await press(confirmButton(renderer));
      assert.equal(o.runs.length, 2, "a real retry is possible");
    }
  });

  it("an operation that ended while the dialog was closed can be confirmed when it opens", async () => {
    const o = owner();
    const renderer = await render(dialog(o.props));

    await press(confirmButton(renderer));
    await update(renderer, { ...o.props, visible: false });
    await act(async () => o.runs[0].resolve());
    await update(renderer, { ...o.props, visible: true });
    assert.deepEqual(states(renderer), IDLE);
    await press(confirmButton(renderer));
    assert.equal(o.runs.length, 2);
  });

  it("another operation is independent, and neither end unlocks the other", async () => {
    const o = owner();
    const open = (operationKey: string, visible = true) => ({ ...o.props, operationKey, visible });
    const renderer = await render(dialog(open("a")));

    await press(confirmButton(renderer));
    await update(renderer, open("a", false));
    await update(renderer, open("b"));
    assert.deepEqual(states(renderer), IDLE);
    await press(confirmButton(renderer));
    assert.equal(o.runs.length, 2);
    assert.deepEqual(states(renderer), BUSY);

    // The earlier one ends: "b" is still running.
    await act(async () => o.runs[0].resolve());
    assert.deepEqual(states(renderer), BUSY);
    await act(async () => confirmButton(renderer).props.onPress());
    assert.equal(o.runs.length, 2);

    // "a" may run again although "b" is not finished, and "b" is remembered.
    await update(renderer, open("a"));
    await press(confirmButton(renderer));
    assert.equal(o.runs.length, 3);
    await update(renderer, open("b"));
    assert.deepEqual(states(renderer), BUSY);
    await act(async () => o.runs[1].reject());
    assert.deepEqual(states(renderer), IDLE);
    await update(renderer, open("a"));
    assert.deepEqual(states(renderer), BUSY);
  });

  it("two dialogs do not lock each other, whatever their keys", async () => {
    const o = owner();
    const other = uiScopes.gallery.sheet;
    const renderer = await render(h("x", null, dialog({ ...o.props, operationKey: "a" }), dialog({ ...o.props, operationKey: "a", testIDScope: other })));

    await press(confirmButton(renderer));
    await press(one(renderer, scopeTestId(other, "confirm")));
    assert.equal(o.runs.length, 2);
  });

  it("ends quietly after an unmount, either way, and the lock does not outlive the component", async () => {
    const o = owner();
    const original = console.error;
    const complaints: unknown[] = [];

    console.error = (...args: unknown[]) => {
      if (!String(args[0]).includes("react-test-renderer is deprecated")) complaints.push(args[0]);
    };

    try {
      for (const end of ["resolve", "reject"] as const) {
        const renderer = await render(dialog({ ...o.props, operationKey: "a" }));
        const late = confirmButton(renderer).props.onPress as () => void;

        await press(confirmButton(renderer));
        await act(async () => renderer.unmount());
        // Outside act() on purpose: an update now would be reported.
        o.runs.at(-1)?.[end]();
        for (let turn = 0; turn < 3; turn += 1) await new Promise((resolve) => setImmediate(resolve));
        late();
      }
    } finally {
      console.error = original;
    }

    assert.deepEqual(complaints, []);
    // The second mount could confirm "a": guarding that is the feature's job.
    assert.equal(o.runs.length, 2);
  });

  it("a press that arrives after closing does nothing", async () => {
    const o = owner();
    const renderer = await render(dialog(o.props));
    const late = [confirmButton(renderer).props.onPress, cancelButton(renderer).props.onPress] as (() => void)[];

    await update(renderer, { ...o.props, visible: false });
    await act(async () => late.forEach((handler) => handler()));
    assert.equal(o.runs.length, 0);
    assert.deepEqual(o.cancels, []);
  });
});

describe("a handler from an earlier opening reaches nothing in a later one (R-13)", () => {
  // Everything a user can trigger, as it was drawn at this moment.
  const capture = (renderer: Renderer) => ({
    Confirm: confirmButton(renderer).props.onPress as () => void,
    Cancel: cancelButton(renderer).props.onPress as () => void,
    "Android Back": hosts(renderer, "rn-Modal")[0].props.onRequestClose as () => void,
    "accessibility escape": one(renderer, scopeTestId(scope, "sheet")).props.onAccessibilityEscape as () => void,
  });
  type Part = keyof ReturnType<typeof capture>;
  const parts: Part[] = ["Confirm", "Cancel", "Android Back", "accessibility escape"];

  // Each opening has its own callbacks, so the log says which one was reached.
  function recorder() {
    const seen: string[] = [];
    const open = (name: string, operationKey: string | undefined, props: Partial<Props> = {}): Partial<Props> => ({
      operationKey,
      onConfirm: () => { seen.push(`confirm ${name}`); },
      onCancel: () => { seen.push(`cancel ${name}`); },
      ...props,
    });

    return { seen, open };
  }

  // [name, key, visible] for each update after the first opening.
  const sequences: Record<string, { first: string | undefined; then: [string, string | undefined, boolean][] }> = {
    "A, close, B": { first: "a", then: [["A", "a", false], ["B", "b", true]] },
    "A, close, A": { first: "a", then: [["A", "a", false], ["A2", "a", true]] },
    "without a key: open, close, open": { first: undefined, then: [["A", undefined, false], ["A2", undefined, true]] },
    "A, close, B, close, A": { first: "a", then: [["A", "a", false], ["B", "b", true], ["B", "b", false], ["A2", "a", true]] },
    "A, B while visible": { first: "a", then: [["B", "b", true]] },
    "A, B, A while visible": { first: "a", then: [["B", "b", true], ["A2", "a", true]] },
    "A, close, key changes while closed, B": { first: "a", then: [["A", "a", false], ["B", "b", false], ["B", "b", true]] },
  };

  for (const [sequence, { first, then }] of Object.entries(sequences)) {
    for (const part of parts) {
      it(`${sequence}: a stale ${part}`, async () => {
        const { seen, open } = recorder();
        const renderer = await render(dialog(open("A", first)));
        const stale = [capture(renderer)[part]];

        for (const [name, key, visible] of then) {
          await update(renderer, open(name, key, { visible }));
          await act(async () => stale.forEach((handler) => handler()));
          assert.deepEqual(seen, [], `${name}, ${visible ? "open" : "closed"}`);
          if (visible) assert.deepEqual(states(renderer), IDLE);
          // The openings in between go stale as well.
          if (visible && name !== then.at(-1)?.[0]) stale.push(capture(renderer)[part]);
        }

        // The opening on screen works, once, and was not locked by the stale calls.
        const last = then.at(-1)?.[0];

        await act(async () => capture(renderer)[part]());
        assert.deepEqual(seen, [`${part === "Confirm" ? "confirm" : "cancel"} ${last}`]);
      });
    }
  }

  it("a stale Confirm starts no promise and leaves the new operation idle", async () => {
    const o = owner();
    const renderer = await render(dialog({ ...o.props, operationKey: "a" }));
    const stale = capture(renderer);

    await update(renderer, { ...o.props, operationKey: "a", visible: false });
    await update(renderer, { ...o.props, operationKey: "b" });
    await act(async () => parts.forEach((part) => stale[part]()));
    assert.equal(o.runs.length, 0);
    assert.deepEqual(o.cancels, []);
    assert.deepEqual(states(renderer), IDLE);

    // The current handler still confirms exactly once, even beside a stale one.
    const current = capture(renderer).Confirm;

    await act(async () => { stale.Confirm(); current(); current(); stale.Confirm(); });
    assert.equal(o.runs.length, 1);
    assert.deepEqual(states(renderer), BUSY);
  });

  it("a pending promise outlives the opening; its old handlers do not, before or after it ends", async () => {
    const o = owner();
    const open = (operationKey: string, visible = true) => ({ ...o.props, operationKey, visible });
    const renderer = await render(dialog(open("a")));
    const firstA = capture(renderer);
    const allStale = (handlers: ReturnType<typeof capture>) => act(async () => parts.forEach((part) => handlers[part]()));

    await press(confirmButton(renderer));
    await update(renderer, open("a", false));
    await update(renderer, open("b"));
    assert.deepEqual(states(renderer), IDLE, "b is available");
    const b = capture(renderer);

    await press(confirmButton(renderer));
    assert.equal(o.runs.length, 2);
    await act(async () => o.runs[0].reject());
    assert.deepEqual(states(renderer), BUSY, "the end of a does not unlock b");

    await update(renderer, open("b", false));
    await update(renderer, open("b"));
    assert.deepEqual(states(renderer), BUSY, "b is still running after a reopen");
    await act(async () => o.runs[1].resolve());
    assert.deepEqual(states(renderer), IDLE);
    await allStale(firstA);
    await allStale(b);
    assert.equal(o.runs.length, 2);
    assert.deepEqual(o.cancels, []);
    await press(confirmButton(renderer));
    assert.equal(o.runs.length, 3);
  });

  it("nothing is reached after an unmount, nor in a dialog mounted afterwards", async () => {
    const { seen, open } = recorder();
    const renderer = await render(dialog(open("A", "a")));
    const stale = capture(renderer);

    await act(async () => renderer.unmount());
    const next = await render(dialog(open("B", "a")));

    await act(async () => parts.forEach((part) => stale[part]()));
    assert.deepEqual(seen, []);
    assert.deepEqual(states(next), IDLE);
  });

  it("an ordinary rerender keeps the opening: an older handler works, with the latest callbacks", async () => {
    for (const part of parts) {
      const { seen, open } = recorder();
      const renderer = await render(dialog(open("first", "a")));
      const handler = capture(renderer)[part];
      const buttons = [confirmButton(renderer), cancelButton(renderer)];

      rn().focused.splice(0);
      // New words, look and callbacks, and a `loading` that comes and goes.
      await update(renderer, open("second", "a", { title: "Löschen?", confirmLabel: "Löschen", cancelLabel: "Abbrechen", destructive: true }));
      await update(renderer, open("third", "a", { loading: true, disabled: true }));
      await update(renderer, open("latest", "a"));
      assert.ok(confirmButton(renderer) === buttons[0] && cancelButton(renderer) === buttons[1], "the buttons were replaced");
      assert.equal(rn().focused.length, 0, "the focus was moved");
      await act(async () => handler());
      assert.deepEqual(seen, [`${part === "Confirm" ? "confirm" : "cancel"} latest`]);
    }
  });

  // React Native's Pressable calls the handler it has when the finger LIFTS, so a
  // touch that began on A would confirm B if both were the same button.
  it("a touch that began in one opening cannot end in the next: its button is gone", async () => {
    const { open } = recorder();

    for (const between of [[], [open("A", "a", { visible: false })]]) {
      const renderer = await render(dialog(open("A", "a")));
      const old = [confirmButton(renderer), cancelButton(renderer)];

      rn().focused.splice(0);
      for (const props of between) await update(renderer, props);
      await update(renderer, open("B", "b"));
      assert.ok(confirmButton(renderer) !== old[0] && cancelButton(renderer) !== old[1], "the same buttons are still there");
      // Modal reports onShow for an opening; a change while visible has none, and
      // the focused button is gone, so Cancel gets the focus as in any opening.
      assert.equal(rn().focused.length, between.length === 0 ? 1 : 0);
    }
  });
});

describe("a confirmation that does not return a promise", () => {
  it("may be tried again after `false` or an exception, which reaches the caller", async () => {
    for (const outcome of ["false", "throw"]) {
      let attempts = 0;
      const onConfirm = () => {
        attempts += 1;
        if (outcome === "throw") throw new Error("synthetic");

        return false as const;
      };
      const renderer = await render(dialog({ onConfirm }));

      for (let round = 1; round <= 3; round += 1) {
        await act(async () => {
          const tap = confirmButton(renderer).props.onPress as () => void;

          if (outcome === "throw") assert.throws(tap, /synthetic/);
          else tap();
        });
        assert.equal(attempts, round, outcome);
        assert.deepEqual(states(renderer), IDLE);
      }
    }
  });

  it("cannot be confirmed or dismissed while the owner says `loading`", async () => {
    const o = owner();
    const renderer = await render(dialog({ ...o.props, loading: true }));

    assert.deepEqual(states(renderer), BUSY);
    await act(async () => { confirmButton(renderer).props.onPress(); cancelButton(renderer).props.onPress(); });
    await androidBack(renderer);
    await escape(renderer);
    assert.equal(o.runs.length, 0);
    assert.deepEqual(o.cancels, []);
  });

  it("takes a result that is not a promise for no answer, whatever it is", async () => {
    // `() => void` accepts a handler that returns anything.
    for (const value of [null, {}, 1, "x", true]) {
      let attempts = 0;
      const onConfirm = (() => { attempts += 1; return value; }) as unknown as Props["onConfirm"];
      const renderer = await render(dialog({ onConfirm }));

      await press(confirmButton(renderer));
      await press(confirmButton(renderer));
      assert.equal(attempts, 1, String(value));
      assert.equal(cancelButton(renderer).props.disabled, false);
    }
  });

  it("locks only the operation that was confirmed", async () => {
    const seen: string[] = [];
    const props = (operationKey: string) => ({ operationKey, onConfirm: () => { seen.push(operationKey); } });
    const renderer = await render(dialog(props("a")));

    for (const key of ["a", "b", "a", "b"]) {
      await update(renderer, props(key));
      await press(confirmButton(renderer));
    }

    assert.deepEqual(seen, ["a", "b"]);
  });
});

describe("no unhandled rejection comes from the dialog (R-11)", () => {
  const child = fileURLToPath(new URL("../component-testing/confirm-rejection.child.ts", import.meta.url));
  const run = (scenario: string, mode: "count" | "strict") =>
    new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
      const args = ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", ...(mode === "strict" ? ["--unhandled-rejections=strict"] : []), child, scenario, mode];
      const proc = spawn(process.execPath, args);
      let out = "";
      let err = "";

      proc.stdout.on("data", (chunk) => { out += chunk; });
      proc.stderr.on("data", (chunk) => { err += chunk; });
      proc.on("close", (code) => resolve({ code, out, err }));
    });

  const expected = {
    // The owner has already dealt with the error it returned.
    handled: { attempts: 1, handled: 1, unhandled: 0, retry: true },
    resolved: { attempts: 1, handled: 0, unhandled: 0, retry: true },
    // The dialog has to look at the promise, so the runtime no longer reports it:
    // an owner that shows nothing gets a dialog that is open and can be retried.
    ignored: { attempts: 1, handled: 0, unhandled: 0, retry: true },
  };

  for (const [scenario, counts] of Object.entries(expected)) {
    it(`${scenario}: counted, and under --unhandled-rejections=strict`, async () => {
      const [counted, strict] = await Promise.all([run(scenario, "count"), run(scenario, "strict")]);

      assert.deepEqual(JSON.parse(counted.out), counts, counted.err);
      assert.equal(strict.code, 0, strict.err);
      // Nothing about the error is written anywhere by the dialog.
      assert.doesNotMatch(counted.out + counted.err + strict.err, /synthetic/);
    });
  }
});
