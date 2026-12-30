// The Graphite theme: one object that assembles every token. Components read
// `graphiteTheme` (or the helpers below); nobody re-declares a colour, size or
// radius. Light scheme only: dark mode is an owner decision (D-07) and is NOT
// implemented, so `scheme` is a literal "light".
import { elevation } from "../tokens/elevation.ts";
import { icons } from "../tokens/icons.ts";
import { motion } from "../tokens/motion.ts";
import { opacity, zIndex } from "../tokens/opacity.ts";
import { borderWidth, radius, shapeRoles } from "../tokens/shape.ts";
import { sizing } from "../tokens/sizing.ts";
import { layoutSpacing, spacing } from "../tokens/spacing.ts";
import { fontFamily, fontScalingPolicy, typographyRoles } from "../tokens/typography.ts";
import { semanticColors } from "./semantic-colors.ts";
import { actionVariants, buttonColors } from "./buttons.ts";
import type { TextColorRole, TypographyRole } from "../tokens/typography.ts";
import type { ActionVariant } from "./buttons.ts";
import type { TextStyleSpec } from "./types.ts";

const textColors: Record<TextColorRole, string> = {
  primary: semanticColors.text.primary,
  secondary: semanticColors.text.secondary,
  muted: semanticColors.text.muted,
  inverse: semanticColors.text.inverse,
  error: semanticColors.status.error.foreground,
  success: semanticColors.status.success.foreground,
  warning: semanticColors.status.warning.foreground,
  info: semanticColors.status.info.foreground,
};

// Metrics of a role, without a colour.
export function typeMetrics(role: TypographyRole): Omit<TextStyleSpec, "color"> {
  const spec = typographyRoles[role];
  const base = {
    fontSize: spec.fontSize,
    lineHeight: spec.lineHeight,
    fontWeight: spec.fontWeight,
    letterSpacing: spec.letterSpacing,
  };

  return spec.tabularNumerals ? { ...base, fontVariant: ["tabular-nums"] } : base;
}

// A fully resolved text style for a role. `color` overrides only the colour role.
// "button" is excluded on purpose: its colour depends on the variant, and a single
// default was white-on-white on the secondary button. Use buttonTextStyle().
export function textStyle(role: Exclude<TypographyRole, "button">, color?: TextColorRole): TextStyleSpec {
  const resolved = color ?? typographyRoles[role].color;

  if (resolved === "action") {
    throw new RangeError("button text colour depends on the variant: use buttonTextStyle()");
  }

  return { ...typeMetrics(role), color: textColors[resolved] };
}

// Variant-aware button label: metrics of the "button" role plus the variant's (or
// the disabled state's) foreground.
export function buttonTextStyle(variant: ActionVariant, state: { readonly disabled?: boolean } = {}): TextStyleSpec {
  if (!actionVariants.includes(variant)) {
    throw new RangeError("unknown button variant");
  }

  return { ...typeMetrics("button"), color: buttonColors(variant, state).foreground };
}

// Interaction states. Colour is never the only signal: pressed changes opacity,
// disabled is also exposed through accessibilityState, selected adds a
// check/filled icon, error adds text.
export const interactionStates = {
  default: { opacity: 1 },
  pressed: { opacity: opacity.pressed },
  focused: { borderColor: semanticColors.border.focused, borderWidth: borderWidth.focus },
  selected: { icon: "active", borderColor: semanticColors.border.focused },
  // Colours only, never opacity as well (see tokens/opacity.ts).
  disabled: {
    opacity: 1,
    backgroundColor: semanticColors.action.disabled.background,
    color: semanticColors.action.disabled.foreground,
  },
  loading: { opacity: 1, announce: "busy" },
  success: { color: semanticColors.status.success.foreground, icon: "check" },
  warning: { color: semanticColors.status.warning.foreground, icon: "alert" },
  error: { color: semanticColors.status.error.foreground, icon: "alert" },
} as const;

export const graphiteTheme = {
  scheme: "light",
  colors: semanticColors,
  fontFamily,
  fontScalingPolicy,
  spacing,
  layoutSpacing,
  radius,
  shapeRoles,
  borderWidth,
  elevation,
  sizing,
  motion,
  opacity,
  zIndex,
  icons,
  interactionStates,
} as const;

export type GraphiteTheme = typeof graphiteTheme;
