import type { Ref } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { interactionStates, textStyle } from "../../theme/graphite.ts";
import { semanticColors } from "../../theme/semantic-colors.ts";
import type { IconName } from "../../tokens/icons.ts";
import { borderWidth, shapeRoles } from "../../tokens/shape.ts";
import { sizing } from "../../tokens/sizing.ts";
import { spacing } from "../../tokens/spacing.ts";
import { fontScalingPolicy } from "../../tokens/typography.ts";
import type { ViewRef } from "../hooks/refs.ts";
import { AppIcon, type IconColor } from "../primitives/app-icon.tsx";
import { useGraphite } from "../providers/graphite-provider.tsx";

export type IconButtonVariant = "neutral" | "primary" | "subtle" | "destructive";

const looks: Record<IconButtonVariant, { background: string; border: string; icon: IconColor }> = {
  neutral: { background: semanticColors.surface.default, border: semanticColors.border.control, icon: "primary" },
  primary: { background: semanticColors.action.primary.background, border: "transparent", icon: "inverse" },
  subtle: { background: "transparent", border: "transparent", icon: "primary" },
  destructive: { background: "transparent", border: "transparent", icon: "error" },
};

export function IconButton({
  icon, accessibilityLabel, accessibilityHint, onPress, variant = "subtle", disabled = false, loading = false, unreadCount = 0, testID, ref,
}: {
  icon: IconName;
  // Required: an icon alone says nothing to a screen reader.
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress: () => void;
  variant?: IconButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  unreadCount?: number;
  testID?: string;
  ref?: Ref<ViewRef>;
}) {
  const { t } = useGraphite();
  const look = looks[variant];
  const inactive = disabled || loading;
  const label = unreadCount > 0 ? `${accessibilityLabel}, ${t("a11y.unread", { count: unreadCount })}` : accessibilityLabel;

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      ref={ref}
      style={({ pressed }) => [
        styles.base,
        disabled && !loading
          ? { backgroundColor: look.background === "transparent" ? "transparent" : semanticColors.action.disabled.background, borderColor: "transparent" }
          : { backgroundColor: look.background, borderColor: look.border },
        pressed && !inactive ? { opacity: interactionStates.pressed.opacity } : null,
      ]}
      testID={testID}
    >
      {loading ? (
        <ActivityIndicator color={variant === "primary" ? semanticColors.action.primary.foreground : semanticColors.text.primary} />
      ) : (
        <AppIcon color={disabled ? "disabled" : look.icon} name={icon} />
      )}
      {unreadCount > 0 ? (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.badge}>
          <Text maxFontSizeMultiplier={fontScalingPolicy.maxMultiplier.badge} style={styles.badgeText}>
            {unreadCount > 99 ? "99+" : String(unreadCount)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    width: sizing.minTarget,
    height: sizing.minTarget,
    borderRadius: shapeRoles.iconButton,
    borderWidth: borderWidth.default,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: 0,
    right: 0,
    minWidth: spacing.lg,
    borderRadius: shapeRoles.badge,
    paddingHorizontal: spacing.xxs,
    alignItems: "center",
    backgroundColor: semanticColors.action.primary.background,
  },
  badgeText: { ...(textStyle("badge", "inverse") as object) },
});
