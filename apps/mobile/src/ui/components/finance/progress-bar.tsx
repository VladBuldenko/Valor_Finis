// Paints a ProgressPresentation from presentProgress(). The fill is clamped for
// drawing only; the text keeps the backend's number (125 % stays 125 %). The bar
// is always accompanied by that text.
//
// Privacy: `label` is the caller's text and may contain anything, so it is not
// spoken while amounts are hidden. Give `hiddenLabel` a name without a value.
import { StyleSheet, View } from "react-native";

import { HIDDEN_VALUE } from "../../finance/money-presentation.ts";
import { presentProgress, type ProgressPresentation } from "../../finance/progress-presentation.ts";
import { semanticColors } from "../../theme/semantic-colors.ts";
import { shapeRoles } from "../../tokens/shape.ts";
import { sizing } from "../../tokens/sizing.ts";
import { layoutSpacing, spacing } from "../../tokens/spacing.ts";
import { AppIcon } from "../primitives/app-icon.tsx";
import { AppText } from "../primitives/app-text.tsx";
import { useGraphite } from "../providers/graphite-provider.tsx";

export type ProgressVariant = "default" | "savings" | "spending";

export function ProgressBar({ progress, label, hiddenLabel, variant = "default", testID }: {
  progress: ProgressPresentation;
  // The accessible name, e.g. the title of what is progressing.
  // Not its value: that is spoken from `progress`.
  label: string;
  // The name while amounts are hidden. Without it a neutral word is spoken.
  hiddenLabel?: string;
  variant?: ProgressVariant;
  testID?: string;
}) {
  const { t, translator, hideAmounts } = useGraphite();
  const hidden = hideAmounts || progress.text === HIDDEN_VALUE;
  const shown = hidden ? presentProgress({ percent: null, status: "normal", hidden: true }, translator) : progress;
  const exceeded = shown.status === "exceeded";
  const fill = exceeded
    ? semanticColors.progress.fillExceeded
    : shown.status === "warning" ? semanticColors.progress.fillWarning
    : variant === "savings" ? semanticColors.progress.fillSavings
    : semanticColors.progress.fill;
  // An exceeded bar already says so in words; otherwise the label would repeat.
  const spoken = !exceeded && shown.statusLabel ? `${shown.accessibilityText}, ${shown.statusLabel}` : shown.accessibilityText;

  return (
    <View
      accessibilityLabel={hidden ? (hiddenLabel ?? t("widget.progress")) : label}
      accessibilityRole="progressbar"
      accessibilityValue={{ text: spoken }}
      accessible
      style={styles.block}
      testID={testID}
    >
      <View style={styles.track}>
        {shown.fillRatio === null ? null : <View style={[styles.fill, { width: `${shown.fillRatio * 100}%`, backgroundColor: fill }]} />}
      </View>
      <View style={styles.row}>
        <AppText variant="label">{shown.text}</AppText>
        {shown.statusLabel ? (
          <View style={styles.status}>
            <AppIcon color="error" name="warning" size="xs" />
            <AppText color="error" style={styles.statusText} variant="label">
              {shown.statusLabel}
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { alignSelf: "stretch", gap: spacing.xxs },
  track: { height: sizing.progressBarHeight, borderRadius: shapeRoles.progressBar, backgroundColor: semanticColors.progress.track, overflow: "hidden" },
  fill: { height: "100%", borderRadius: shapeRoles.progressBar },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: layoutSpacing.iconGap },
  status: { flexDirection: "row", alignItems: "center", gap: spacing.xxs, flexShrink: 1 },
  statusText: { flexShrink: 1 },
});
