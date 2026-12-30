import { MoneyText, ProgressBar, StatusBadge, useGraphite } from "../../src/ui/components/index.ts";
import { presentMoney } from "../../src/ui/finance/money-presentation.ts";
import { presentProgress, type ProgressStatus } from "../../src/ui/finance/progress-presentation.ts";
import { uiScopes } from "../../src/ui/test-ids.ts";
import { useGallery } from "../context.ts";
import { Panel } from "../parts.tsx";
import { useWidgetDemo } from "../widget-demo.ts";
import { DemoWidget, WidgetControls } from "./demo-widget.tsx";

export function GoalWidget() {
  const demo = useWidgetDemo("goal");

  return (
    <>
      <WidgetControls demo={demo} testIDScope={uiScopes.gallery.goalState} />
      <DemoWidget demo={demo} testIDScope={uiScopes.gallery.goalWidget} />
    </>
  );
}

export function SpendingWidget() {
  const demo = useWidgetDemo("spending");

  return (
    <>
      <WidgetControls demo={demo} testIDScope={uiScopes.gallery.spendingState} />
      <DemoWidget demo={demo} testIDScope={uiScopes.gallery.spendingWidget} />
    </>
  );
}

const samples: [string | null, ProgressStatus][] = [
  ["0.00", "normal"], ["1.00", "normal"], ["25.00", "normal"], ["50.00", "normal"], ["75.00", "warning"], ["99.00", "warning"],
  ["100.00", "warning"], ["125.00", "exceeded"], [null, "normal"],
];

export function Progress() {
  const { g } = useGallery();
  const { translator, format, hideAmounts } = useGraphite();

  return (
    <>
      <Panel>
        {samples.map(([percent, status], index) => (
          <ProgressBar
            key={percent ?? "none"}
            label={g("progress.sample", { number: index + 1 })}
            progress={presentProgress({ percent, status, hidden: hideAmounts }, translator, format)}
          />
        ))}
        <ProgressBar
          hiddenLabel={g("demo.savingsGoal")}
          label={g("demo.savingsGoal")}
          progress={presentProgress({ percent: "30.62", status: "normal", hidden: hideAmounts }, translator, format)}
          variant="savings"
        />
      </Panel>
      {/* A legend of the possible words: fixed, attached to no amount, never hidden. */}
      <Panel title={g("progress.badgeExamples")}>
        <StatusBadge label={g("state.normal")} tone="neutral" />
        <StatusBadge label={g("state.reached")} tone="positive" />
        <StatusBadge label={g("state.used")} tone="warning" />
        <StatusBadge label={g("state.exceeded")} tone="negative" />
        <StatusBadge label={g("demo.longSpending")} tone="informational" />
      </Panel>
      <Panel>
        <MoneyText money={presentMoney({ amount: "155.00", currency: "EUR", hidden: hideAmounts }, translator, format)} />
      </Panel>
    </>
  );
}
