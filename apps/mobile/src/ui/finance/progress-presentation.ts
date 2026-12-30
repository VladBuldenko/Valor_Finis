// Progress presentation. The backend decides the status (on track / exceeded) and
// the percentage; this module only turns them into text and a PAINT ratio.
import { formatPercent, parseDecimal } from "../localization/format.ts";
import type { FormatTarget } from "../localization/regions.ts";
import type { Translator } from "../localization/translate.ts";
import { EMPTY_VALUE, HIDDEN_VALUE } from "./money-presentation.ts";

export type ProgressStatus = "normal" | "warning" | "exceeded";

export type ProgressPresentation = {
  readonly text: string;
  readonly accessibilityText: string;
  // 0..1 width of the painted fill. Clamped for drawing ONLY: 142 % paints a full bar
  // and `text` still says 142 %. null = nothing to paint (missing or malformed).
  readonly fillRatio: number | null;
  readonly status: ProgressStatus;
  // Words for a known exceeded state, to be shown next to the value: colour alone
  // must not carry it, and it stays known when the percentage does not.
  readonly statusLabel?: string;
};

export function presentProgress(
  input: { readonly percent: string | null | undefined; readonly status: ProgressStatus; readonly hidden?: boolean },
  translator: Translator,
  format: FormatTarget = translator.locale,
): ProgressPresentation {
  const { t } = translator;

  // Privacy mode: a percentage, a fill width or an "over budget" word would each
  // say something about the hidden amounts, so none of them is produced.
  if (input.hidden) {
    return { text: HIDDEN_VALUE, accessibilityText: t("finance.progressHidden"), fillRatio: null, status: "normal" };
  }
  const exceeded = input.status === "exceeded";
  const statusLabel = exceeded ? { statusLabel: t("widget.overBudget") } : {};
  const parsed = input.percent === null || input.percent === undefined ? null : parseDecimal(input.percent);
  const text = parsed && input.percent ? formatPercent(input.percent, format) : null;

  if (!parsed || text === null) {
    // No number is invented; a status the backend already decided is still said.
    return {
      text: EMPTY_VALUE,
      accessibilityText: exceeded ? t("finance.progressOverUnknown") : t("finance.progressUnavailable"),
      fillRatio: null,
      status: input.status,
      ...statusLabel,
    };
  }

  // Paint-only arithmetic on a display value; the displayed number is the backend's.
  const painted = parsed.negative ? 0 : Math.min(Number(`${parsed.integer}.${parsed.fraction || "0"}`) / 100, 1);

  return {
    text,
    // An exceeded state is spoken, not only coloured.
    accessibilityText: exceeded ? t("finance.over", { percent: text }) : text,
    fillRatio: painted,
    status: input.status,
    ...statusLabel,
  };
}
