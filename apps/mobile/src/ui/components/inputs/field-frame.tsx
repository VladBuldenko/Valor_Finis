// Internal: label, helper and error around a control. The control itself carries
// the accessible name, so the visible label is hidden from screen readers.
import { useEffect, type ReactNode } from "react";
import { AccessibilityInfo, Platform, StyleSheet, View } from "react-native";

import { spacing } from "../../tokens/spacing.ts";
import { AppIcon } from "../primitives/app-icon.tsx";
import { AppText } from "../primitives/app-text.tsx";

export function FieldFrame({ label, required, helper, error, children }: {
  label: string;
  required?: boolean;
  helper?: string;
  error?: string;
  children: ReactNode;
}) {
  // Android announces the live region below; iOS needs the explicit announcement.
  useEffect(() => {
    if (error && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

  return (
    <View style={styles.field}>
      <AppText accessibilityElementsHidden importantForAccessibility="no-hide-descendants" variant="label">
        {required ? `${label} *` : label}
      </AppText>
      {children}
      {error ? (
        <View accessibilityLiveRegion="polite" style={styles.message}>
          <AppIcon color="error" name="error" size="xs" />
          <AppText style={styles.flex} variant="error">
            {error}
          </AppText>
        </View>
      ) : helper ? (
        <AppText variant="helper">{helper}</AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xxs, alignSelf: "stretch" },
  message: { flexDirection: "row", alignItems: "flex-start", gap: spacing.xxs },
  flex: { flex: 1 },
});
