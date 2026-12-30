// Run by confirm-dialog.test.ts in its own process, because the test runner
// itself reacts to unhandled rejections. Prints what happened as one JSON line.
import { createElement as h } from "react";

import { scopeTestId, uiScopes } from "../test-ids.ts";
import { registerComponentLoader } from "./register.ts";
import { act, one, render } from "./render.ts";

registerComponentLoader();

const { ConfirmDialog } = await import("../components/index.ts");

const scenario = process.argv[2];
const counts = { attempts: 0, handled: 0, unhandled: 0 };

// Under --unhandled-rejections=strict nothing listens: a stray rejection ends the process.
if (process.argv[3] === "count") process.on("unhandledRejection", () => { counts.unhandled += 1; });

const onConfirm = () => {
  counts.attempts += 1;

  if (scenario === "resolved") return Promise.resolve();

  const promise = Promise.reject(new Error("synthetic"));

  if (scenario === "handled") promise.catch(() => { counts.handled += 1; });

  return promise;
};
const scope = uiScopes.gallery.dialog;
const renderer = await render(h(ConfirmDialog, { visible: true, title: "T", confirmLabel: "Yes", onConfirm, onCancel: () => {}, testIDScope: scope }));

await act(async () => one(renderer, scopeTestId(scope, "confirm")).props.onPress());
// Rejections are reported after the microtasks of the turn, so give them turns.
for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setImmediate(resolve));

const retry = !one(renderer, scopeTestId(scope, "confirm")).props.disabled;

await act(async () => renderer.unmount());
console.log(JSON.stringify({ ...counts, retry }));
