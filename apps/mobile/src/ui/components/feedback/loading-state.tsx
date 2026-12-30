import { ActivityIndicator, StyleSheet, View } from "react-native";

import { semanticColors } from "../../theme/semantic-colors.ts";
import { sizing } from "../../tokens/sizing.ts";
import { layoutSpacing, spacing } from "../../tokens/spacing.ts";
import { scopeTestId, type TestIdScope } from "../../test-ids.ts";
import { useReduceMotion } from "../hooks/use-reduce-motion.ts";
import { AppIcon } from "../primitives/app-icon.tsx";
import { AppText } from "../primitives/app-text.tsx";
import { useGraphite } from "../providers/graphite-provider.tsx";

export function LoadingState({ label, compact = false, fullscreen = false, testIDScope }: {
  label?: string;
  // One line, inside a card.
  compact?: boolean;
  fullscreen?: boolean;
  testIDScope?: TestIdScope;
}) {
  const { t } = useGraphite();
  const reduceMotion = useReduceMotion();
  const text = label ?? t("state.loading");

  return (
    <View
      accessibilityLabel={text}
      accessibilityLiveRegion="polite"
      accessibilityState={{ busy: true }}
      accessible
      // A reserved height keeps the content below from jumping when data arrives.
      style={[styles.base, compact ? styles.compact : styles.block, fullscreen ? styles.fullscreen : null]}
      testID={testIDScope ? scopeTestId(testIDScope, "loading") : undefined}
    >
      {reduceMotion ? <AppIcon color="secondary" name="more" /> : <ActivityIndicator color={semanticColors.text.primary} />}
      <AppText align="center" color="secondary" variant="secondary">
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: "center", justifyContent: "center", gap: layoutSpacing.iconGap },
  compact: { flexDirection: "row", minHeight: sizing.minTarget },
  block: { minHeight: spacing.max * 2, padding: spacing.md },
  fullscreen: { flex: 1 },
});
