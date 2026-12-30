// A surface. With `onPress` the whole card is ONE target, so it must not contain
// other controls; put buttons in a plain card instead.
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";

import { interactionStates } from "../../theme/graphite.ts";
import { semanticColors } from "../../theme/semantic-colors.ts";
import { elevation } from "../../tokens/elevation.ts";
import { borderWidth, shapeRoles } from "../../tokens/shape.ts";
import { layoutSpacing } from "../../tokens/spacing.ts";

export type CardVariant = "elevated" | "outlined" | "flat";

type Base = {
  children: ReactNode;
  variant?: CardVariant;
  padding?: "card" | "financial" | "none";
  testID?: string;
};

export type CardProps = Base &
  (
    | { onPress?: undefined; accessibilityLabel?: undefined; accessibilityHint?: undefined; disabled?: undefined }
    | { onPress: () => void; accessibilityLabel: string; accessibilityHint?: string; disabled?: boolean }
  );

export function Card({ children, variant = "elevated", padding = "card", testID, onPress, accessibilityLabel, accessibilityHint, disabled }: CardProps) {
  const surface = [styles.card, styles[variant], styles[`${padding}Padding`]];

  if (!onPress) {
    return (
      <View style={surface} testID={testID}>
        {children}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [...surface, pressed ? (interactionStates.pressed as ViewStyle) : null]}
      testID={testID}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: shapeRoles.card, backgroundColor: semanticColors.surface.default, gap: layoutSpacing.cardGap },
  elevated: elevation.surface,
  outlined: { borderWidth: borderWidth.default, borderColor: semanticColors.border.default },
  flat: {},
  cardPadding: { padding: layoutSpacing.cardPadding },
  financialPadding: { padding: layoutSpacing.financialCardPadding },
  nonePadding: {},
});
