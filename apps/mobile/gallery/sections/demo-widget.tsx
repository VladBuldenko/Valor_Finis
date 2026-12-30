// One widget with its Details, AI (demo) and More sheets. It draws a WidgetDemo
// (widget-demo.ts) and keeps no state of its own.
import { useRef } from "react";

import {
  AppText, BottomSheet, Button, FinancialWidget, MoneyText, SelectField, useGraphite, type FinancialWidgetState, type ViewRef,
} from "../../src/ui/components/index.ts";
import { goalWidgetView, spendingWidgetView, type WidgetView } from "../../src/ui/finance/widget-presentation.ts";
import { formatMonthYear } from "../../src/ui/localization/format.ts";
import { optionTestId, scopeTestId, uiScopes, type TestIdScope } from "../../src/ui/test-ids.ts";
import { sessionInstanceKeys } from "../../src/ui/testing/session-instance-keys.ts";
import { useGallery } from "../context.ts";
import { goals, goalVariants, periodDate, spendingInput, spendingPeriods, spendingVariants, type SpendingPeriod } from "../fixtures.ts";
import { Panel } from "../parts.tsx";
import type { WidgetDemo, WidgetMenuItem, WidgetVariant } from "../widget-demo.ts";

// The selectors above a widget. They always describe the widget that is shown.
export function WidgetControls({ demo, testIDScope }: { demo: WidgetDemo; testIDScope: TestIdScope }) {
  const { g } = useGallery();
  const variants = demo.kind === "goal" ? goalVariants : spendingVariants;

  return (
    <>
      <SelectField
        label={g("state.label")}
        onChange={(key) => demo.setVariant(key as WidgetVariant)}
        options={variants.map((key) => ({ key, label: g(`state.${key}`) }))}
        testIDScope={testIDScope}
        value={demo.variant}
      />
      {demo.kind === "spending" ? (
        <SelectField
          label={g("period.label")}
          onChange={(key) => demo.setPeriod(key as SpendingPeriod)}
          options={spendingPeriods.map((key) => ({ key, label: g(`period.${key}`) }))}
          testIDScope={uiScopes.gallery.spendingPeriod}
          value={demo.period}
        />
      ) : null}
    </>
  );
}

export function DemoWidget({ demo, testIDScope }: { demo: WidgetDemo; testIDScope: TestIdScope }) {
  const { g } = useGallery();
  const { t, translator, format, hideAmounts } = useGraphite();
  const details = useRef<ViewRef>(null);
  const assistant = useRef<ViewRef>(null);
  const more = useRef<ViewRef>(null);
  const restore = useRef<ViewRef>(null);

  const { kind, variant, variants, period, compact, hidden, sheet } = demo;
  const context = { translator, format, hidden: hideAmounts };
  const state: FinancialWidgetState = variant === "loading" || variant === "error" || variant === "empty" ? variant : "ready";
  const full: WidgetView = kind === "goal" ? goalWidgetView(goals[variants.goal], context) : spendingWidgetView(spendingInput(variants.spending, period), context);
  const view = compact ? { ...full, secondary: [] } : full;

  const title = kind === "goal"
    ? g(variant === "longTitle" ? "demo.longGoal" : "demo.apartment")
    : g(variant === "longTitle" ? "demo.longSpending" : "demo.groceries");
  const subtitle = kind === "goal"
    ? g("demo.savingsGoal")
    : period === "thisWeek"
      ? `${g("demo.weeklySpending")} · ${g("period.thisWeek")}`
      : `${g("demo.monthlySpending")} · ${formatMonthYear(periodDate[period], format)}`;

  const menu: { id: WidgetMenuItem; label: string }[] = [
    { id: "change", label: g("widget.change") },
    ...(kind === "spending" ? [{ id: "period" as const, label: g("widget.period") }] : []),
    { id: "customize", label: g(compact ? "widget.customizeFull" : "widget.customizeCompact") },
    { id: "hide", label: g("widget.hide") },
  ];
  const close = () => demo.setSheet(null);

  return (
    <>
      {hidden ? (
        <Panel>
          <AppText accessibilityLiveRegion="polite">{g("widget.hidden")}</AppText>
          <Button fullWidth label={g("widget.restore", { title })} onPress={demo.restore} ref={restore} testID={scopeTestId(testIDScope, "action")} variant="secondary" />
        </Panel>
      ) : (
        <FinancialWidget
          assistantRef={assistant}
          detailsRef={details}
          icon={kind === "goal" ? "goal" : "budget"}
          moreRef={more}
          note={g("widget.assistantShort")}
          onOpenAssistant={() => demo.setSheet("assistant")}
          onOpenDetails={() => demo.setSheet("details")}
          onOpenMore={() => demo.setSheet("more")}
          onRetry={demo.retry}
          state={state}
          subtitle={subtitle}
          testIDScope={testIDScope}
          title={title}
          view={view}
        />
      )}

      {/* The sheets stay mounted when the widget is hidden from the menu, so the
          menu can finish closing and hand the focus to the Restore button. */}
      <BottomSheet onClose={close} returnFocusRef={details} testIDScope={uiScopes.gallery.widgetDetails} title={g("widget.detailsTitle", { title })} visible={sheet === "details"}>
        {state === "ready" ? (
          [full.primary, full.comparison, ...full.secondary].map((figure) => (
            <Panel key={figure.id} title={figure.label}>
              <MoneyText money={figure.value} />
            </Panel>
          ))
        ) : (
          <AppText variant="bodyMedium">{t("widget.noData")}</AppText>
        )}
        <AppText variant="helper">{g("widget.detailsNote")}</AppText>
      </BottomSheet>

      <BottomSheet onClose={close} returnFocusRef={assistant} testIDScope={uiScopes.gallery.widgetAssistant} title={g("widget.assistantTitle")} visible={sheet === "assistant"}>
        <AppText variant="bodyMedium">{title}</AppText>
        <AppText>{g("widget.assistantNote")}</AppText>
      </BottomSheet>

      <BottomSheet onClose={close} returnFocusRef={hidden ? restore : more} testIDScope={uiScopes.gallery.widgetMore} title={g("widget.moreTitle")} visible={sheet === "more"}>
        {menu.map((item) => (
          <Button
            fullWidth
            key={item.id}
            label={item.label}
            onPress={() => demo.runMenu(item.id)}
            testID={optionTestId(uiScopes.gallery.widgetMore, sessionInstanceKeys.keyFor("widget_menu", item.id, uiScopes.gallery.widgetMore))}
            variant="secondary"
          />
        ))}
      </BottomSheet>
    </>
  );
}
