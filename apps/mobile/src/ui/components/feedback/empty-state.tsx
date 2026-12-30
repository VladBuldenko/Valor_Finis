import { StyleSheet, View } from "react-native";

import type { IconName } from "../../tokens/icons.ts";
import { layoutSpacing, spacing } from "../../tokens/spacing.ts";
import { scopeTestId, type TestIdScope } from "../../test-ids.ts";
import { Button } from "../actions/button.tsx";
import { AppIcon } from "../primitives/app-icon.tsx";
import { AppText } from "../primitives/app-text.tsx";

export type StateAction = { readonly label: string; readonly onPress: () => void; readonly disabled?: boolean };

// The words belong to the screen: "no expenses" and "no goals" are different sentences.
// With an action the scope is required: the buttons take their ids from it.
export type EmptyStateProps = { icon: IconName; title: string; description?: string } & (
  | { action?: undefined; secondaryAction?: undefined; testIDScope?: TestIdScope }
  | { action?: StateAction; secondaryAction?: StateAction; testIDScope: TestIdScope }
);

export function EmptyState({ icon, title, description, action, secondaryAction, testIDScope }: EmptyStateProps) {
  return (
    <View style={styles.box} testID={testIDScope ? scopeTestId(testIDScope, "empty") : undefined}>
      <AppIcon color="muted" name={icon} size="xl" />
      <AppText align="center" variant="cardTitle">
        {title}
      </AppText>
      {description ? (
        <AppText align="center" color="secondary">
          {description}
        </AppText>
      ) : null}
      {action ? (
        <Button
          disabled={action.disabled}
          fullWidth
          label={action.label}
          onPress={action.onPress}
          testID={testIDScope ? scopeTestId(testIDScope, "action") : undefined}
        />
      ) : null}
      {secondaryAction ? (
        <Button
          disabled={secondaryAction.disabled}
          fullWidth
          label={secondaryAction.label}
          onPress={secondaryAction.onPress}
          testID={testIDScope ? scopeTestId(testIDScope, "secondary") : undefined}
          variant="tertiary"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", gap: layoutSpacing.listItemGap, padding: spacing.xl },
});
