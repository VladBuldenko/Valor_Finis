// The Home widget. It renders a WidgetView (finance/widget-presentation.ts) and
// reports intent through three callbacks; it knows no route, service or AI API.
import type { RefObject } from "react";
import { StyleSheet, View } from "react-native";

import type { ViewRef } from "../hooks/refs.ts";

import type { WidgetView } from "../../finance/widget-presentation.ts";
import { semanticColors } from "../../theme/semantic-colors.ts";
import type { IconName } from "../../tokens/icons.ts";
import { shapeRoles } from "../../tokens/shape.ts";
import { sizing } from "../../tokens/sizing.ts";
import { layoutSpacing, spacing } from "../../tokens/spacing.ts";
import { scopeTestId, type TestIdScope } from "../../test-ids.ts";
import { Button } from "../actions/button.tsx";
import { ErrorState } from "../feedback/error-state.tsx";
import { LoadingState } from "../feedback/loading-state.tsx";
import { Card } from "../layout/card.tsx";
import { AppIcon } from "../primitives/app-icon.tsx";
import { AppText } from "../primitives/app-text.tsx";
import { Divider } from "../primitives/divider.tsx";
import { useGraphite } from "../providers/graphite-provider.tsx";
import { MoneyText, type MoneyTone } from "./money-text.tsx";
import { ProgressBar } from "./progress-bar.tsx";
import { StatusBadge } from "./status-badge.tsx";

export type FinancialWidgetState = "ready" | "loading" | "error" | "empty";
export type FinancialWidgetAction = "details" | "assistant" | "more";

export type FinancialWidgetProps = {
  title: string;
  // A period or a short description.
  subtitle?: string;
  icon: IconName;
  state?: FinancialWidgetState;
  // Required for state "ready".
  view?: WidgetView;
  onOpenDetails?: () => void;
  onOpenAssistant?: () => void;
  onOpenMore?: () => void;
  onRetry?: () => void;
  disabledActions?: Partial<Record<FinancialWidgetAction, boolean>>;
  // Shown under the actions, e.g. that an assistant is only a demonstration.
  note?: string;
  // For the overlays these buttons open: pass one as returnFocusRef.
  detailsRef?: RefObject<ViewRef | null>;
  assistantRef?: RefObject<ViewRef | null>;
  moreRef?: RefObject<ViewRef | null>;
  testIDScope: TestIdScope;
};

export function FinancialWidget({
  title, subtitle, icon, state = "ready", view, onOpenDetails, onOpenAssistant, onOpenMore, onRetry, disabledActions, note,
  detailsRef, assistantRef, moreRef, testIDScope,
}: FinancialWidgetProps) {
  const { t, hideAmounts } = useGraphite();
  const tone: MoneyTone = view?.progressVariant === "savings" ? "savings" : "expense";
  // A status word would say something about hidden amounts.
  const status = hideAmounts ? undefined : view?.status;
  // The same words under the progress bar need no badge above it too.
  const badge = status && status.label !== view?.progress.statusLabel ? status : undefined;
  const progressName = `${t("widget.progress")}: ${title}`;
  const named = (action: string) => t("widget.actionFor", { action, title });

  return (
    <Card padding="financial" testID={testIDScope ? scopeTestId(testIDScope, "card") : undefined}>
      <View style={styles.header}>
        <View style={styles.icon}>
          <AppIcon name={icon} />
        </View>
        <View style={styles.titles}>
          <AppText variant="cardTitle">{title}</AppText>
          {subtitle ? <AppText variant="helper">{subtitle}</AppText> : null}
        </View>
      </View>

      {state === "loading" ? <LoadingState compact testIDScope={testIDScope} /> : null}
      {state === "error" ? <ErrorState onRetry={onRetry} testIDScope={testIDScope} /> : null}
      {state === "empty" || (state === "ready" && !view) ? (
        <View style={styles.block}>
          <AppText variant="bodyMedium">{t("widget.noData")}</AppText>
          <AppText variant="helper">{t("widget.noDataHint")}</AppText>
        </View>
      ) : null}

      {state === "ready" && view ? (
        <View style={styles.block}>
          {badge ? <StatusBadge label={badge.label} tone={badge.tone} /> : null}
          <View>
            <AppText variant="label">{view.primary.label}</AppText>
            <MoneyText money={view.primary.value} size="large" tone={status?.tone === "negative" ? "exceeded" : tone} />
          </View>
          <Figure label={view.comparison.label} value={view.comparison.value} />
          {view.secondary.map((figure) => (
            <Figure key={figure.id} label={figure.label} value={figure.value} />
          ))}
          <ProgressBar hiddenLabel={progressName} label={progressName} progress={view.progress} variant={view.progressVariant} />
        </View>
      ) : null}

      <Divider />
      <View style={styles.actions}>
        <Button
          accessibilityLabel={named(t("widget.details"))}
          compact
          disabled={disabledActions?.details || !onOpenDetails}
          label={t("widget.details")}
          leftIcon="details"
          onPress={() => onOpenDetails?.()}
          ref={detailsRef}
          testID={testIDScope ? scopeTestId(testIDScope, "details") : undefined}
          variant="tertiary"
        />
        <Button
          accessibilityLabel={named(t("widget.assistant"))}
          compact
          disabled={disabledActions?.assistant || !onOpenAssistant}
          label={t("widget.assistant")}
          leftIcon="assistant"
          onPress={() => onOpenAssistant?.()}
          ref={assistantRef}
          testID={testIDScope ? scopeTestId(testIDScope, "assistant") : undefined}
          variant="tertiary"
        />
        <Button
          accessibilityLabel={named(t("widget.more"))}
          compact
          disabled={disabledActions?.more || !onOpenMore}
          label={t("widget.moreShort")}
          leftIcon="more"
          onPress={() => onOpenMore?.()}
          ref={moreRef}
          testID={testIDScope ? scopeTestId(testIDScope, "more") : undefined}
          variant="tertiary"
        />
      </View>
      {note ? <AppText variant="caption">{note}</AppText> : null}
    </Card>
  );
}

// Label and amount on one line, wrapping onto two when they do not fit.
function Figure({ label, value }: { label: string; value: WidgetView["comparison"]["value"] }) {
  return (
    <View style={styles.figure}>
      <AppText color="secondary" style={styles.figureLabel} variant="secondary">
        {label}
      </AppText>
      <MoneyText money={value} size="small" />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: layoutSpacing.headerGap },
  icon: {
    width: sizing.minTarget,
    height: sizing.minTarget,
    borderRadius: shapeRoles.iconButton,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: semanticColors.background.primary,
  },
  titles: { flex: 1 },
  block: { gap: spacing.xs },
  figure: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", columnGap: spacing.sm },
  figureLabel: { flexShrink: 1 },
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: layoutSpacing.buttonGap },
});
