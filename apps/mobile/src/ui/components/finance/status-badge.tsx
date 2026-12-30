// A status in words with an icon: colour is never the only signal. It does not
// know what the words are about and therefore does not hide them: a status that
// says something about an amount is left out by its owner in privacy mode, as
// widget-presentation.ts and FinancialWidget do.
import { StyleSheet, View } from "react-native";

import { semanticColors } from "../../theme/semantic-colors.ts";
import type { IconName } from "../../tokens/icons.ts";
import { shapeRoles } from "../../tokens/shape.ts";
import { spacing } from "../../tokens/spacing.ts";
import { AppIcon, type IconColor } from "../primitives/app-icon.tsx";
import { AppText } from "../primitives/app-text.tsx";

export type StatusTone = "neutral" | "positive" | "warning" | "negative" | "informational";

const looks: Record<StatusTone, { icon: IconName; color: IconColor; surface: string }> = {
  neutral: { icon: "information", color: "secondary", surface: semanticColors.background.primary },
  positive: { icon: "success", color: "success", surface: semanticColors.status.success.surface },
  warning: { icon: "warning", color: "warning", surface: semanticColors.status.warning.surface },
  negative: { icon: "error", color: "error", surface: semanticColors.status.error.surface },
  informational: { icon: "information", color: "info", surface: semanticColors.status.info.surface },
};

export function StatusBadge({ tone = "neutral", label, icon, testID }: {
  tone?: StatusTone;
  label: string;
  icon?: IconName;
  testID?: string;
}) {
  const look = looks[tone];

  return (
    <View accessibilityLabel={label} accessible style={[styles.badge, { backgroundColor: look.surface }]} testID={testID}>
      <AppIcon color={look.color} name={icon ?? look.icon} size="xs" />
      <AppText color={look.color === "secondary" ? "secondary" : (look.color as "success" | "warning" | "error" | "info")} style={styles.label} variant="label">
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    gap: spacing.xxs,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xxs,
    borderRadius: shapeRoles.input,
  },
  label: { flexShrink: 1 },
});
