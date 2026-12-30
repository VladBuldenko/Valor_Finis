// One icon family, addressed by meaning. Decorative unless it is given a label.
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps } from "react";

import { semanticColors } from "../../theme/semantic-colors.ts";
import { icons, type IconName } from "../../tokens/icons.ts";
import { sizing, type IconSize } from "../../tokens/sizing.ts";

export const iconColors = {
  primary: semanticColors.text.primary,
  secondary: semanticColors.text.secondary,
  muted: semanticColors.text.muted,
  inverse: semanticColors.text.inverse,
  success: semanticColors.status.success.foreground,
  warning: semanticColors.status.warning.foreground,
  error: semanticColors.status.error.foreground,
  info: semanticColors.status.info.foreground,
  assistant: semanticColors.accent.assistant.foreground,
  disabled: semanticColors.action.disabled.foreground,
} as const;

export type IconColor = keyof typeof iconColors;

export function AppIcon({ name, size = "md", color = "primary", active = false, accessibilityLabel, testID }: {
  name: IconName;
  size?: IconSize;
  color?: IconColor;
  // The filled form, for a selected destination.
  active?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const decorative = !accessibilityLabel;

  return (
    <Ionicons
      accessibilityElementsHidden={decorative}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={decorative ? undefined : "image"}
      accessible={!decorative}
      color={iconColors[color]}
      importantForAccessibility={decorative ? "no-hide-descendants" : "yes"}
      name={icons[name][active ? 1 : 0] as ComponentProps<typeof Ionicons>["name"]}
      size={sizing.icon[size]}
      testID={testID}
    />
  );
}
