// The only way library text is drawn: a typography role, never a raw size.
// Font scaling is always on; amounts are never truncated and never split.
import type { ReactNode, Ref } from "react";
import { StyleSheet, Text, type StyleProp, type TextProps, type TextStyle } from "react-native";

import type { TextRef } from "../hooks/refs.ts";
import type { ActionVariant } from "../../theme/buttons.ts";
import { buttonTextStyle, textStyle } from "../../theme/graphite.ts";
import { fontScalingPolicy, type TextColorRole, type TypographyRole } from "../../tokens/typography.ts";

const roles = {
  display: "displayAmount",
  largeAmount: "largeAmount",
  financialAmount: "amount",
  screenTitle: "screenTitle",
  sectionTitle: "sectionTitle",
  cardTitle: "cardTitle",
  body: "body",
  bodyMedium: "bodyEmphasized",
  secondary: "secondary",
  caption: "caption",
  label: "label",
  helper: "secondary",
  error: "error",
} as const satisfies Record<string, Exclude<TypographyRole, "button">>;

export type AppTextVariant = keyof typeof roles | "button";

export const textVariants = [...Object.keys(roles), "button"] as AppTextVariant[];

const HEADERS: readonly AppTextVariant[] = ["screenTitle", "sectionTitle", "cardTitle"];
// A cut-off or split amount reads as a different amount, so an amount stays on
// one line and shrinks as far as it has to.
const AMOUNTS: readonly AppTextVariant[] = ["display", "largeAmount", "financialAmount"];

export type AppTextProps = Omit<TextProps, "style" | "children" | "allowFontScaling" | "adjustsFontSizeToFit" | "role"> & {
  variant?: AppTextVariant;
  // Overrides the role's colour.
  color?: TextColorRole;
  // Only for variant "button", whose colour depends on the action.
  action?: ActionVariant;
  disabled?: boolean;
  // Marks text in any variant as an amount: one line, shrinking, never cut off.
  isAmount?: boolean;
  align?: "left" | "center" | "right";
  // Layout only (flex, margins). Sizes and colours come from the variant.
  style?: StyleProp<TextStyle>;
  ref?: Ref<TextRef>;
  children: ReactNode;
};

export function AppText({
  variant = "body", color, action = "primary", disabled, isAmount = false, align, style, numberOfLines, ellipsizeMode, accessibilityRole, children, ...rest
}: AppTextProps) {
  const amount = isAmount || AMOUNTS.includes(variant);
  const typography = variant === "button" ? buttonTextStyle(action, { disabled }) : textStyle(roles[variant], color);
  const cap = variant === "caption" ? fontScalingPolicy.maxMultiplier.caption : undefined;

  return (
    <Text
      {...rest}
      accessibilityRole={accessibilityRole ?? (HEADERS.includes(variant) ? "header" : undefined)}
      adjustsFontSizeToFit={amount}
      ellipsizeMode={amount ? undefined : ellipsizeMode}
      maxFontSizeMultiplier={rest.maxFontSizeMultiplier ?? cap}
      numberOfLines={amount ? 1 : numberOfLines}
      style={[typography as TextStyle, align ? alignment[align] : null, style]}
    >
      {children}
    </Text>
  );
}

const alignment = StyleSheet.create({
  left: { textAlign: "left" },
  center: { textAlign: "center" },
  right: { textAlign: "right" },
});
