// What a Home financial widget shows, built from backend decimal STRINGS. No
// amount, difference or percentage is computed here: the caller passes every
// value the backend reported, including `remaining` and `percent`.
import type { FormatTarget } from "../localization/regions.ts";
import type { Translator } from "../localization/translate.ts";
import { presentMoney, type MoneyPresentation } from "./money-presentation.ts";
import { presentProgress, type ProgressPresentation } from "./progress-presentation.ts";

export type WidgetFigure = { readonly id: string; readonly label: string; readonly value: MoneyPresentation };
export type WidgetStatus = { readonly tone: "positive" | "warning" | "negative"; readonly label: string };

export type WidgetView = {
  readonly primary: WidgetFigure;
  readonly comparison: WidgetFigure;
  readonly secondary: readonly WidgetFigure[];
  readonly progress: ProgressPresentation;
  readonly progressVariant: "savings" | "spending";
  readonly status?: WidgetStatus;
};

type Amount = string | null | undefined;

export type WidgetContext = {
  readonly translator: Translator;
  readonly format?: FormatTarget;
  readonly hidden?: boolean;
};

const figure = (id: string, label: string, amount: Amount, currency: string, context: WidgetContext): WidgetFigure => ({
  id,
  label,
  value: presentMoney({ amount, currency, hidden: context.hidden }, context.translator, context.format ?? context.translator.locale),
});

export type GoalWidgetInput = {
  readonly currency: string;
  readonly saved: Amount;
  readonly target: Amount;
  readonly remaining: Amount;
  readonly monthlyContribution?: Amount;
  // The backend's percentage string, shown exactly as sent.
  readonly percent: Amount;
  // The backend's verdict, never derived from the amounts here.
  readonly reached?: boolean;
};

export function goalWidgetView(input: GoalWidgetInput, context: WidgetContext): WidgetView {
  const { t } = context.translator;
  const { currency } = input;
  const secondary = [figure("remaining", t("widget.remaining"), input.remaining, currency, context)];

  if (input.monthlyContribution !== undefined) {
    secondary.push(figure("monthly", t("widget.monthlyContribution"), input.monthlyContribution, currency, context));
  }

  return {
    primary: figure("saved", t("widget.saved"), input.saved, currency, context),
    comparison: figure("target", t("widget.target"), input.target, currency, context),
    secondary,
    progress: presentProgress({ percent: input.percent, status: "normal", hidden: context.hidden }, context.translator, context.format ?? context.translator.locale),
    progressVariant: "savings",
    // A status says something about hidden amounts, so privacy mode drops it.
    ...(input.reached && !context.hidden ? { status: { tone: "positive" as const, label: t("widget.goalReached") } } : {}),
  };
}

export type SpendingStatus = "within" | "warning" | "used" | "exceeded";

export type SpendingWidgetInput = {
  readonly currency: string;
  readonly spent: Amount;
  readonly budget: Amount;
  readonly remaining: Amount;
  readonly percent: Amount;
  readonly status: SpendingStatus;
};

export function spendingWidgetView(input: SpendingWidgetInput, context: WidgetContext): WidgetView {
  const { t } = context.translator;
  const { currency } = input;
  const progressStatus = input.status === "exceeded" ? "exceeded" : input.status === "within" ? "normal" : "warning";
  const status: WidgetStatus | undefined =
    input.status === "exceeded" ? { tone: "negative", label: t("widget.overBudget") }
    : input.status === "used" ? { tone: "warning", label: t("widget.budgetUsed") }
    : undefined;

  return {
    primary: figure("spent", t("widget.spent"), input.spent, currency, context),
    comparison: figure("budget", t("widget.budget"), input.budget, currency, context),
    secondary: [figure("remaining", t("widget.remaining"), input.remaining, currency, context)],
    progress: presentProgress({ percent: input.percent, status: progressStatus, hidden: context.hidden }, context.translator, context.format ?? context.translator.locale),
    progressVariant: "spending",
    ...(status && !context.hidden ? { status } : {}),
  };
}
