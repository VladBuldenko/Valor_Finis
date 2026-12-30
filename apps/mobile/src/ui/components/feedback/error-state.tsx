// A failure the user can act on. It takes only finished, localized sentences -
// never an Error object - so no stack, status body or identifier can reach the
// screen. The caller keeps its own error mapping.
import { useEffect } from "react";
import { AccessibilityInfo, Platform, StyleSheet, View } from "react-native";

import { layoutSpacing, spacing } from "../../tokens/spacing.ts";
import { scopeTestId, type TestIdScope } from "../../test-ids.ts";
import { Button } from "../actions/button.tsx";
import { AppIcon } from "../primitives/app-icon.tsx";
import { AppText } from "../primitives/app-text.tsx";
import { useGraphite } from "../providers/graphite-provider.tsx";
import type { StateAction } from "./empty-state.tsx";

// With a button the scope is required: the buttons take their ids from it.
export type ErrorStateProps = { title?: string; message?: string; retrying?: boolean } & (
  | { onRetry?: undefined; action?: undefined; testIDScope?: TestIdScope }
  | { onRetry?: () => void; action?: StateAction; testIDScope: TestIdScope }
);

export function ErrorState({ title, message, onRetry, retrying = false, action, testIDScope }: ErrorStateProps) {
  const { t } = useGraphite();
  const heading = title ?? t("state.error");

  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message ? `${heading}. ${message}` : heading);
  }, [heading, message]);

  return (
    <View style={styles.box} testID={testIDScope ? scopeTestId(testIDScope, "error") : undefined}>
      <View accessibilityLiveRegion="assertive" accessibilityRole="alert" accessible style={styles.message}>
        <AppIcon color="error" name="error" size="lg" />
        <AppText align="center" variant="bodyMedium">
          {heading}
        </AppText>
        {message ? (
          <AppText align="center" color="secondary">
            {message}
          </AppText>
        ) : null}
      </View>
      {onRetry ? (
        <Button
          fullWidth
          label={t("action.retry")}
          loading={retrying}
          onPress={onRetry}
          testID={testIDScope ? scopeTestId(testIDScope, "retry") : undefined}
          variant="secondary"
        />
      ) : null}
      {action ? (
        <Button
          disabled={action.disabled}
          fullWidth
          label={action.label}
          onPress={action.onPress}
          testID={testIDScope ? scopeTestId(testIDScope, "action") : undefined}
          variant="tertiary"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: layoutSpacing.buttonGap, paddingVertical: spacing.sm },
  message: { alignItems: "center", gap: spacing.xxs },
});
