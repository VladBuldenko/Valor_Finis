// Public automation contract. IDs survive copy, locale and layout changes.
// Format and rules: testing/test-id-rules.ts. Convention: docs/ux/09.
// This module is the ONLY place that registers or builds an identifier.
//
//   uiIds          WIRED: each id is applied to exactly one native element today and
//                  verified against the source by graphite.test.mjs.
//   uiScopes       caller-owned PREFIXES handed to shared components; they expand to
//                  <scope>.loading|empty|error|retry (and similar).
//   reservedUiIds  RESERVED names for surfaces that do not exist yet. They are valid
//                  and unique today so future screens cannot collide; each moves into
//                  uiIds in the commit that wires it. Never reuse a retired id.
//   uiItemBases    bases for repeated elements: <base>.<instance key>
//   uiPickerPrefixes  prefixes a picker expands into <prefix>.open|clear|close
import { INSTANCE_KEY, TestIdError, type InstanceKey } from "./testing/test-id-rules.ts";

export const uiIds = {
  home: {
    screen: "vf.home.screen",
    overview: "vf.home.overview",
    accounts: "vf.home.accounts",
    income: "vf.home.income",
    transfers: "vf.home.transfers",
    expenses: "vf.home.expenses",
    analytics: "vf.home.analytics",
    budgets: "vf.home.budgets",
    categories: "vf.home.categories",
    goals: "vf.home.goals",
    inbox: "vf.home.inbox",
    rules: "vf.home.rules",
    scanReceipt: "vf.home.scan_receipt",
    signOut: "vf.home.sign_out"
  },
  expense: {
    screen: "vf.expense.screen",
    title: "vf.expense.title",
    amount: "vf.expense.amount",
    currency: "vf.expense.currency",
    expenseDate: "vf.expense.expense_date",
    description: "vf.expense.description",
    category: "vf.expense.category",
    submit: "vf.expense.submit",
    categoryClose: "vf.expense.category_close",
    categoryClear: "vf.expense.category_clear",
    account: "vf.expense.account"
  }
} as const;

export const uiScopes = {
  home: {
    // QueryBoundary of the "This month" card: vf.home.summary.loading|error|retry
    summary: "vf.home.summary"
  }
} as const;

export const reservedUiIds = {
  auth: {
    loginEmail: "vf.auth.login.email",
    loginPassword: "vf.auth.login.password",
    loginSubmit: "vf.auth.login.submit"
  },
  home: {
    profile: "vf.home.profile",
    ai: "vf.home.ai",
    menu: "vf.home.menu",
    availableDetails: "vf.home.widget.available.details",
    availableAi: "vf.home.widget.available.ai",
    availableMore: "vf.home.widget.available.more",
    savingsDetails: "vf.home.widget.savings.details",
    savingsAi: "vf.home.widget.savings.ai",
    savingsMore: "vf.home.widget.savings.more",
    budgetDetails: "vf.home.widget.budget.details",
    budgetAi: "vf.home.widget.budget.ai",
    budgetMore: "vf.home.widget.budget.more"
  },
  navigation: {
    home: "vf.navigation.home",
    activity: "vf.navigation.activity",
    accounts: "vf.navigation.accounts",
    planning: "vf.navigation.planning",
    insights: "vf.navigation.insights",
    add: "vf.navigation.add"
  },
  expense: {
    cancel: "vf.expense.cancel",
    error: "vf.expense.error"
  },
  goal: {
    create: "vf.goal.create",
    amount: "vf.goal.amount",
    save: "vf.goal.save"
  },
  overlay: {
    confirmAccept: "vf.overlay.confirm.accept",
    confirmCancel: "vf.overlay.confirm.cancel"
  },
  // Screen-level state (one per route). Section-level state uses a scope instead.
  state: {
    loading: "vf.state.loading",
    empty: "vf.state.empty",
    error: "vf.state.error",
    retry: "vf.state.retry"
  }
} as const;

// Dynamic, repeated elements: itemTestId(base, instanceKeys.keyFor(kind, entityId)).
// Bases are reserved here so two features cannot claim the same one.
export const uiItemBases = {
  accountRow: "vf.accounts.account_row",
  expenseRow: "vf.activity.expense_row",
  incomeRow: "vf.activity.income_row",
  goalCard: "vf.planning.goal_card",
  homeWidget: "vf.home.widget_card",
  // Wired: the selectable rows of the expense form's account and category lists.
  expenseAccountOption: "vf.expense.account.option",
  expenseCategoryOption: "vf.expense.category_option"
} as const;

export const uiPickerPrefixes = [uiIds.expense.account] as const;

type Leaves<T> = T extends string ? T : { [K in keyof T]: Leaves<T[K]> }[keyof T];

export type TestIdScope = Leaves<typeof uiScopes>;
export type TestIdItemBase = Leaves<typeof uiItemBases>;
export type TestIdPickerPrefix = (typeof uiPickerPrefixes)[number];

const STATE_PARTS = ["loading", "empty", "error", "retry"] as const;
const PICKER_PARTS = ["open", "clear", "close"] as const;

export type StatePart = (typeof STATE_PARTS)[number];
export type PickerPart = (typeof PICKER_PARTS)[number];

const leaves = (value: unknown): string[] =>
  typeof value === "string" ? [value] : Object.values(value as Record<string, unknown>).flatMap(leaves);

const registeredScopes = new Set(leaves(uiScopes));
const registeredBases = new Set(leaves(uiItemBases));
const registeredPrefixes = new Set<string>(uiPickerPrefixes);

// The types stop typed callers; these checks stop untyped ones. A failure is a
// programmer error, and the message never repeats the rejected value.

// <scope>.loading|empty|error|retry for a shared state component.
export function scopeTestId(scope: TestIdScope, part: StatePart): string {
  if (!registeredScopes.has(scope)) throw new TestIdError("unregistered_scope");
  if (!STATE_PARTS.includes(part)) throw new TestIdError("unknown_part");

  return `${scope}.${part}`;
}

export function stateTestIds(scope: TestIdScope): Readonly<Record<StatePart, string>> {
  return {
    loading: scopeTestId(scope, "loading"),
    empty: scopeTestId(scope, "empty"),
    error: scopeTestId(scope, "error"),
    retry: scopeTestId(scope, "retry")
  };
}

// <prefix>.open|clear|close for a picker control.
export function pickerTestId(prefix: TestIdPickerPrefix, part: PickerPart): string {
  if (!registeredPrefixes.has(prefix)) throw new TestIdError("unregistered_prefix");
  if (!PICKER_PARTS.includes(part)) throw new TestIdError("unknown_part");

  return `${prefix}.${part}`;
}

// <base>.<instance key> for one row or card of a repeated component.
export function itemTestId(base: TestIdItemBase, instanceKey: InstanceKey): string {
  if (!registeredBases.has(base)) throw new TestIdError("unregistered_base");
  if (!INSTANCE_KEY.test(instanceKey)) throw new TestIdError("invalid_instance_key");

  return `${base}.${instanceKey}`;
}
