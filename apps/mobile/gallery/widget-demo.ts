// The state of one demo widget, and the only place where it changes. The widget,
// its sheets and the selectors above it all read this, so they cannot disagree.
// Nothing is saved, sent or computed.
import { useEffect, useReducer } from "react";

import { spendingPeriods, type GoalVariant, type SpendingPeriod, type SpendingVariant } from "./fixtures.ts";

export type WidgetKind = "goal" | "spending";
export type WidgetSheet = "details" | "assistant" | "more";
export type WidgetMenuItem = "change" | "period" | "customize" | "hide";
export type WidgetVariant = GoalVariant | SpendingVariant;

type Variants = { readonly goal: GoalVariant; readonly spending: SpendingVariant };

export type WidgetDemoState = {
  readonly kind: WidgetKind;
  // Each widget keeps its own state, so changing there and back loses nothing.
  readonly variants: Variants;
  readonly period: SpendingPeriod;
  readonly compact: boolean;
  readonly hidden: boolean;
  readonly sheet: WidgetSheet | null;
  // A retry is running for the widget that is shown.
  readonly retrying: boolean;
};

type Action =
  | { type: "variant"; variant: WidgetVariant }
  | { type: "period"; period: SpendingPeriod }
  | { type: "sheet"; sheet: WidgetSheet | null }
  | { type: "menu"; item: WidgetMenuItem }
  | { type: "restore" }
  | { type: "retry" }
  | { type: "loaded" };

const recovered: Variants = { goal: "normal", spending: "within" };

const withVariant = (state: WidgetDemoState, variant: WidgetVariant): WidgetDemoState => ({ ...state, variants: { ...state.variants, [state.kind]: variant } });

function menu(state: WidgetDemoState, item: WidgetMenuItem): WidgetDemoState {
  switch (item) {
    case "change": {
      // An unfinished retry did not succeed: the widget that is left failed still.
      const left = state.retrying ? withVariant(state, "error") : state;

      return { ...left, retrying: false, kind: state.kind === "goal" ? "spending" : "goal" };
    }
    case "period":
      return { ...state, period: spendingPeriods[(spendingPeriods.indexOf(state.period) + 1) % spendingPeriods.length] };
    case "customize":
      return { ...state, compact: !state.compact };
    case "hide":
      return { ...state, hidden: true };
  }
}

function reduce(state: WidgetDemoState, action: Action): WidgetDemoState {
  switch (action.type) {
    case "variant":
      // A choice made by hand wins over a retry that is still running.
      return { ...withVariant(state, action.variant), retrying: false };
    case "period":
      return { ...state, period: action.period };
    case "sheet":
      return { ...state, sheet: action.sheet };
    case "menu":
      // A second tap while the menu slides away does nothing.
      return state.sheet === "more" ? { ...menu(state, action.item), sheet: null } : state;
    case "restore":
      return { ...state, hidden: false };
    case "retry":
      return state.variants[state.kind] === "error" ? { ...withVariant(state, "loading"), retrying: true } : state;
    case "loaded":
      return state.retrying ? { ...withVariant(state, recovered[state.kind]), retrying: false } : state;
  }
}

const RETRY_MS = 1200;

export type WidgetDemo = WidgetDemoState & {
  readonly variant: WidgetVariant;
  readonly setVariant: (variant: WidgetVariant) => void;
  readonly setPeriod: (period: SpendingPeriod) => void;
  readonly setSheet: (sheet: WidgetSheet | null) => void;
  readonly runMenu: (item: WidgetMenuItem) => void;
  readonly restore: () => void;
  readonly retry: () => void;
};

export function useWidgetDemo(kind: WidgetKind, variants: Partial<Variants> = {}): WidgetDemo {
  const [state, dispatch] = useReducer(reduce, {
    kind,
    variants: { ...recovered, ...variants },
    period: "thisMonth",
    compact: false,
    hidden: false,
    sheet: null,
    retrying: false,
  });
  const { retrying } = state;

  // Whatever ends the retry early, or unmounts the demo, also clears its timer.
  useEffect(() => {
    if (!retrying) return undefined;

    const timer = setTimeout(() => dispatch({ type: "loaded" }), RETRY_MS);

    return () => clearTimeout(timer);
  }, [retrying]);

  return {
    ...state,
    variant: state.variants[state.kind],
    setVariant: (variant) => dispatch({ type: "variant", variant }),
    setPeriod: (period) => dispatch({ type: "period", period }),
    setSheet: (sheet) => dispatch({ type: "sheet", sheet }),
    runMenu: (item) => dispatch({ type: "menu", item }),
    restore: () => dispatch({ type: "restore" }),
    retry: () => dispatch({ type: "retry" }),
  };
}
