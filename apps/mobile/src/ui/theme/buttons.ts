// The colour contract of an action. A button's text colour is meaningless without
// its variant, so it is resolved here and nowhere else.
import { semanticColors } from "./semantic-colors.ts";

export const actionVariants = ["primary", "secondary", "tertiary", "destructive"] as const;
export type ActionVariant = (typeof actionVariants)[number];

export type ActionColors = {
  readonly foreground: string;
  // Absent for a text-only action.
  readonly background?: string;
  readonly border?: string;
};

// Disabled looks the same for every variant that has a fill; a text-only action
// keeps no fill and only mutes its text. No opacity is involved.
export function buttonColors(variant: ActionVariant, state: { readonly disabled?: boolean } = {}): ActionColors {
  const colors: ActionColors = semanticColors.action[variant];

  if (!state.disabled) {
    return colors;
  }

  return colors.background
    ? semanticColors.action.disabled
    : { foreground: semanticColors.action.disabled.foreground };
}
