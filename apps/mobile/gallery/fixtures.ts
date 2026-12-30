// SYNTHETIC demonstration data, shaped like backend responses: decimal strings,
// percentages with two decimals (the backend rounds half to even: 24500/80000
// is "30.62"), remaining amounts floored at zero. Nothing here is real, and
// nothing is computed on the device.
import type { GoalWidgetInput, SpendingWidgetInput } from "../src/ui/finance/widget-presentation.ts";

export const goalVariants = ["normal", "reached", "noTarget", "large", "longTitle", "empty", "loading", "error"] as const;
export type GoalVariant = (typeof goalVariants)[number];

const apartment: GoalWidgetInput = {
  currency: "EUR",
  saved: "24500.00",
  target: "80000.00",
  remaining: "55500.00",
  monthlyContribution: "1200.00",
  percent: "30.62",
};

export const goals: Record<GoalVariant, GoalWidgetInput> = {
  normal: apartment,
  reached: { ...apartment, saved: "80000.00", remaining: "0.00", percent: "100.00", reached: true },
  noTarget: { ...apartment, target: null, remaining: null, percent: null },
  large: { ...apartment, saved: "1234567.89", target: "9999999999.99", remaining: "9998765432.10", monthlyContribution: "999999.99", percent: "0.01" },
  longTitle: apartment,
  empty: apartment,
  loading: apartment,
  error: apartment,
};

export const spendingVariants = ["within", "used", "exceeded", "noBudget", "large", "longTitle", "empty", "loading", "error"] as const;
export type SpendingVariant = (typeof spendingVariants)[number];

export const spendingPeriods = ["thisMonth", "lastMonth", "thisWeek"] as const;
export type SpendingPeriod = (typeof spendingPeriods)[number];

const groceries: SpendingWidgetInput = { currency: "EUR", spent: "345.00", budget: "500.00", remaining: "155.00", percent: "69.00", status: "within" };

// A fixed calendar date, so screenshots and tests do not change with the clock.
export const periodDate: Record<SpendingPeriod, string> = { thisMonth: "2026-12-01", lastMonth: "2026-11-01", thisWeek: "2026-12-28" };

const periodFigures: Record<SpendingPeriod, SpendingWidgetInput> = {
  thisMonth: groceries,
  lastMonth: { ...groceries, spent: "462.40", remaining: "37.60", percent: "92.48", status: "warning" },
  thisWeek: { ...groceries, spent: "96.15", budget: "125.00", remaining: "28.85", percent: "76.92" },
};

export function spendingInput(variant: SpendingVariant, period: SpendingPeriod): SpendingWidgetInput {
  switch (variant) {
    case "used":
      return { ...groceries, spent: "500.00", remaining: "0.00", percent: "100.00", status: "used" };
    case "exceeded":
      return { ...groceries, spent: "620.00", remaining: "0.00", percent: "124.00", status: "exceeded" };
    case "noBudget":
      return { ...groceries, budget: null, remaining: null, percent: null };
    case "large":
      return { ...groceries, spent: "8765432.10", budget: "9999999999.99", remaining: "9991234567.89", percent: "0.09" };
    default:
      return periodFigures[period];
  }
}

// Picker options. The keys are stable synthetic values, not database ids.
export const categoryKeys = ["groceries", "transport", "housing", "health", "leisure"] as const;
export const accountKeys = ["daily", "savings", "travel"] as const;
export const accountCurrency: Record<(typeof accountKeys)[number], string> = { daily: "EUR", savings: "EUR", travel: "CHF" };

export const amountSamples = ["0", "0.01", "1", "100", "1000.50", "1000,50", "", "12,", "1,000.50", "0.005", "99999999999", "abc"] as const;
