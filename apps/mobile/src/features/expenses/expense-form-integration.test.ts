// The real Add Expense screen, rendered with a mocked React Native and mocked
// services. It pins the behaviour a component migration must not change: the
// payload, validation, the duplicate-tap guard, the idempotency key and test ids.
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";

import { registerComponentLoader } from "../../ui/component-testing/register.ts";
import { act, byTestID, exposed, one, press, render, rn, settle, type, type Renderer } from "../../ui/component-testing/render.ts";
import { uiIds } from "../../ui/test-ids.ts";

const services = new URL("../../ui/component-testing/mocks/expense-screen.mjs", import.meta.url).href;

registerComponentLoader({
  "expo-router": services,
  "expo-crypto": services,
  "../auth/auth-context": services,
  "./expense.service": services,
  "../categories/category.service": services,
  "../accounts/account.service": services,
});

const { ExpensesScreen } = await import("./expenses-screen.tsx");

type ExpenseState = { created: Record<string, unknown>[]; uuid: number; hold: Promise<void> | null; fail: Error | null };

const world = () => (globalThis as unknown as { __expense: ExpenseState }).__expense;

async function mount(): Promise<Renderer> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
  const renderer = await render(createElement(QueryClientProvider, { client }, createElement(ExpensesScreen)));

  await settle();

  return renderer;
}

async function fill(renderer: Renderer, title: string, amount: string): Promise<void> {
  await type(one(renderer, uiIds.expense.title), title);
  await type(one(renderer, uiIds.expense.amount), amount);
  await type(one(renderer, uiIds.expense.expenseDate), "2026-12-29");
}

describe("Add Expense form (rendered, mocked native layer and services)", () => {
  beforeEach(() => {
    Object.assign(world(), { created: [], uuid: 0, hold: null, fail: null });
    rn()?.alerts.splice(0);
  });

  it("sends exactly the normalised payload and then clears the form", async () => {
    const renderer = await mount();

    await fill(renderer, "  Coffee  ", " 3,50 ");
    await press(one(renderer, uiIds.expense.submit));
    await settle();

    assert.deepEqual(world().created, [
      {
        category_id: null,
        title: "Coffee",
        amount: "3.50",
        currency: "EUR",
        expense_date: "2026-12-29",
        description: null,
        client_request_id: "00000000-0000-4000-8000-000000000001",
      },
    ]);
    assert.equal(one(renderer, uiIds.expense.title).props.value, "");
    assert.equal(one(renderer, uiIds.expense.amount).props.value, "");
    assert.equal(one(renderer, uiIds.expense.expenseDate).props.value, "2026-12-29");
    await act(async () => renderer.unmount());
  });

  it("rejects invalid input with the same message and sends nothing", async () => {
    const renderer = await mount();

    await fill(renderer, "", "3.50");
    await press(one(renderer, uiIds.expense.submit));
    await fill(renderer, "Coffee", "1,000.50");
    await press(one(renderer, uiIds.expense.submit));

    assert.deepEqual(rn().alerts, [
      ["Invalid expense", "Title is required."],
      ["Invalid expense", "Amount must be a positive number with up to 2 decimal places."],
    ]);
    assert.deepEqual(world().created, []);
    await act(async () => renderer.unmount());
  });

  it("does not send twice while the first request is in flight", async () => {
    const renderer = await mount();
    let release = () => {};

    world().hold = new Promise<void>((resolve) => { release = resolve; });
    await fill(renderer, "Coffee", "3.50");

    const submit = one(renderer, uiIds.expense.submit);
    const onPress = submit.props.onPress;

    await act(async () => {
      onPress();
      onPress();
    });
    await settle();
    await press(one(renderer, uiIds.expense.submit));

    assert.equal(world().created.length, 1);
    assert.equal(one(renderer, uiIds.expense.submit).props.disabled, true);
    await act(async () => { release(); });
    await settle();
    assert.equal(one(renderer, uiIds.expense.submit).props.disabled, false);
    await act(async () => renderer.unmount());
  });

  it("keeps the idempotency key and the typed values when a submit fails", async () => {
    const renderer = await mount();

    world().fail = new Error("synthetic failure");
    await fill(renderer, "Coffee", "3.50");
    await press(one(renderer, uiIds.expense.submit));
    await settle();
    assert.equal(one(renderer, uiIds.expense.title).props.value, "Coffee");

    world().fail = null;
    await press(one(renderer, uiIds.expense.submit));
    await settle();

    assert.equal(world().created.length, 2);
    assert.equal(world().created[1].client_request_id, world().created[0].client_request_id);
    await act(async () => renderer.unmount());
  });

  it("keeps the form's test ids, each on exactly one element", async () => {
    const renderer = await mount();

    for (const id of [uiIds.expense.title, uiIds.expense.amount, uiIds.expense.currency, uiIds.expense.expenseDate, uiIds.expense.description, uiIds.expense.category, uiIds.expense.submit]) {
      assert.equal(byTestID(renderer, id).length, 1, id);
    }

    assert.doesNotMatch(exposed(renderer), /synthetic-user/);
    await act(async () => renderer.unmount());
  });
});
