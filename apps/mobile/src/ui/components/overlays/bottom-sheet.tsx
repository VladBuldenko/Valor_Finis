// A controlled sheet over the React Native Modal. Closes with its Close button,
// the backdrop, the Android back button and the iOS escape gesture. It does not
// implement swipe-to-dismiss or resizable detents.
import { useRef, type ReactNode, type RefObject } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { semanticColors } from "../../theme/semantic-colors.ts";
import { elevation } from "../../tokens/elevation.ts";
import { shapeRoles } from "../../tokens/shape.ts";
import { sizing } from "../../tokens/sizing.ts";
import { layoutSpacing, spacing } from "../../tokens/spacing.ts";
import { scopeTestId, type TestIdScope } from "../../test-ids.ts";
import { IconButton } from "../actions/icon-button.tsx";
import { moveAccessibilityFocus, useReturnFocus } from "../hooks/accessibility-focus.ts";
import type { TextRef, ViewRef } from "../hooks/refs.ts";
import { useReduceMotion } from "../hooks/use-reduce-motion.ts";
import { AppText } from "../primitives/app-text.tsx";
import { useGraphite } from "../providers/graphite-provider.tsx";

export function BottomSheet({ visible, title, onClose, children, dismissOnBackdrop = true, returnFocusRef, testIDScope }: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  // Turn off when closing would lose typed input.
  dismissOnBackdrop?: boolean;
  // The control that opened the sheet, so screen-reader focus can go back to it.
  returnFocusRef?: RefObject<ViewRef | null>;
  testIDScope: TestIdScope;
}) {
  const { t } = useGraphite();
  const reduceMotion = useReduceMotion();
  const insets = useSafeAreaInsets();
  const heading = useRef<TextRef>(null);

  const returnFocus = useReturnFocus(visible, returnFocusRef);

  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      onDismiss={returnFocus}
      onRequestClose={onClose}
      onShow={() => moveAccessibilityFocus(heading)}
      statusBarTranslucent
      transparent
      visible={visible}
    >
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.root}>
        <Pressable
          accessible={false}
          onPress={dismissOnBackdrop ? onClose : undefined}
          style={styles.backdrop}
          testID={testIDScope ? scopeTestId(testIDScope, "backdrop") : undefined}
        />
        <View
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}
          testID={testIDScope ? scopeTestId(testIDScope, "sheet") : undefined}
        >
          <View style={styles.header}>
            <AppText ref={heading} style={styles.title} variant="sectionTitle">
              {title}
            </AppText>
            <IconButton
              accessibilityLabel={t("action.close")}
              icon="close"
              onPress={onClose}
              testID={testIDScope ? scopeTestId(testIDScope, "close") : undefined}
            />
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" style={styles.scroll}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: semanticColors.overlay.backdrop },
  sheet: {
    width: "100%",
    maxWidth: sizing.contentMaxWidth,
    maxHeight: "85%",
    alignSelf: "center",
    paddingHorizontal: layoutSpacing.modalPadding,
    paddingTop: spacing.sm,
    borderTopLeftRadius: shapeRoles.bottomSheetTop,
    borderTopRightRadius: shapeRoles.bottomSheetTop,
    backgroundColor: semanticColors.surface.elevated,
    ...elevation.overlay,
  },
  header: { flexDirection: "row", alignItems: "center", gap: layoutSpacing.headerGap, minHeight: sizing.minTarget },
  title: { flex: 1 },
  // Long content scrolls inside the sheet instead of pushing it off screen.
  scroll: { flexGrow: 0 },
  body: { gap: layoutSpacing.listItemGap, paddingVertical: spacing.xs },
});
