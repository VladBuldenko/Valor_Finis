// Variants keep the FOUNDATION-001 names: "secondary" is the outlined button and
// "tertiary" the text-only (ghost) one. While `loading` the button ignores
// presses and keeps its size. It adds no debounce: a mutation's own duplicate
// guard stays where it is.
import { useState, type Ref } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";

import { buttonColors, type ActionVariant } from "../../theme/buttons.ts";
import { buttonTextStyle, interactionStates } from "../../theme/graphite.ts";
import { semanticColors } from "../../theme/semantic-colors.ts";
import type { IconName } from "../../tokens/icons.ts";
import { borderWidth, shapeRoles } from "../../tokens/shape.ts";
import { sizing } from "../../tokens/sizing.ts";
import { layoutSpacing, spacing } from "../../tokens/spacing.ts";
import type { ViewRef } from "../hooks/refs.ts";
import { AppIcon, type IconColor } from "../primitives/app-icon.tsx";
import { AppText } from "../primitives/app-text.tsx";

export type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: ActionVariant;
  disabled?: boolean;
  loading?: boolean;
  leftIcon?: IconName;
  rightIcon?: IconName;
  fullWidth?: boolean;
  // Less side padding; the target stays 48 high.
  compact?: boolean;
  // Only when the visible label is not enough, e.g. "Details: Groceries".
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
  ref?: Ref<ViewRef>;
};

const iconColor = (variant: ActionVariant, disabled: boolean): IconColor => {
  if (disabled) return "disabled";

  return variant === "primary" || variant === "destructive" ? "inverse" : "primary";
};

export function Button({
  label, onPress, variant = "primary", disabled = false, loading = false, leftIcon, rightIcon, fullWidth = false, compact = false,
  accessibilityLabel, accessibilityHint, testID, ref,
}: ButtonProps) {
  const [focused, setFocused] = useState(false);
  // A loading button keeps its own colours: it is busy, not unavailable.
  const greyed = disabled && !loading;
  const colors = buttonColors(variant, { disabled: greyed });
  const inactive = disabled || loading;
  const ring = focused ? borderWidth.focus : borderWidth.default;
  const tint = iconColor(variant, greyed);

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onBlur={() => setFocused(false)}
      onFocus={() => setFocused(true)}
      onPress={onPress}
      ref={ref}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: colors.background,
          borderColor: focused ? semanticColors.border.focused : (colors.border ?? "transparent"),
          borderWidth: ring,
          paddingHorizontal: (compact ? spacing.sm : spacing.lg) - ring,
          paddingVertical: spacing.xs - ring,
        },
        fullWidth ? styles.full : styles.hug,
        pressed && !inactive ? { opacity: interactionStates.pressed.opacity } : null,
      ]}
      testID={testID}
    >
      <View style={[styles.content, loading ? styles.invisible : null]}>
        {leftIcon ? <AppIcon color={tint} name={leftIcon} size="sm" /> : null}
        <AppText action={variant} align="center" disabled={greyed} style={styles.label} variant="button">
          {label}
        </AppText>
        {rightIcon ? <AppIcon color={tint} name={rightIcon} size="sm" /> : null}
      </View>
      {loading ? (
        <View pointerEvents="none" style={styles.spinner}>
          <ActivityIndicator color={buttonTextStyle(variant).color} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: sizing.control.minHeight, minWidth: sizing.minTarget, borderRadius: shapeRoles.button, justifyContent: "center", alignItems: "center" },
  full: { alignSelf: "stretch" },
  hug: { alignSelf: "flex-start" },
  content: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: layoutSpacing.iconGap, maxWidth: "100%" },
  label: { flexShrink: 1 },
  invisible: { opacity: 0 },
  spinner: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
});
