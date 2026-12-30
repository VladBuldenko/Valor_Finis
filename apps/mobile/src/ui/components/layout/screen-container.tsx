// Page frame: safe area, Graphite background, readable width, keyboard handling.
// Under a native header keep the default edges; without one add "top". Lists
// that virtualise must use scroll={false} and scroll themselves.
import type { ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";

import { semanticColors } from "../../theme/semantic-colors.ts";
import { sizing } from "../../tokens/sizing.ts";
import { layoutSpacing } from "../../tokens/spacing.ts";
import { scopeTestId, type TestIdScope } from "../../test-ids.ts";

const DEFAULT_EDGES: readonly Edge[] = ["left", "right", "bottom"];

// Pull to refresh is a control, so it requires the scope its id comes from.
export type ScreenContainerProps = {
  children: ReactNode;
  scroll?: boolean;
  edges?: readonly Edge[];
  refreshing?: boolean;
  // Keeps the last control reachable above a floating navigation bar.
  floatingNavigation?: boolean;
  testID?: string;
} & ({ onRefresh?: undefined; testIDScope?: TestIdScope } | { onRefresh?: () => void; testIDScope: TestIdScope });

export function ScreenContainer({
  children, scroll = true, edges = DEFAULT_EDGES, refreshing = false, onRefresh, floatingNavigation = false, testID, testIDScope,
}: ScreenContainerProps) {
  const content = [styles.content, floatingNavigation ? styles.aboveNavigation : null];

  return (
    <SafeAreaView edges={edges} style={styles.screen} testID={testID}>
      {scroll ? (
        <ScrollView
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={content}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            onRefresh ? (
              <RefreshControl
                onRefresh={onRefresh}
                refreshing={refreshing}
                testID={testIDScope ? scopeTestId(testIDScope, "refresh") : undefined}
              />
            ) : undefined
          }
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.fill, content]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: semanticColors.background.primary },
  fill: { flex: 1 },
  content: {
    width: "100%",
    maxWidth: sizing.contentMaxWidth,
    alignSelf: "center",
    paddingHorizontal: layoutSpacing.screenHorizontal,
    paddingVertical: layoutSpacing.screenVertical,
    gap: layoutSpacing.formField,
  },
  aboveNavigation: {
    paddingBottom: sizing.floatingNavigation.height + sizing.floatingNavigation.bottomMargin + layoutSpacing.bottomNavigationClearance,
  },
});
