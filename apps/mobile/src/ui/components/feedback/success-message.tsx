// A short confirmation. Show it only AFTER the operation is confirmed; it never
// decides that itself. It disappears after `duration` and cleans up its timer.
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Platform, StyleSheet } from "react-native";

import { semanticColors } from "../../theme/semantic-colors.ts";
import { motionDuration } from "../../tokens/motion.ts";
import { shapeRoles } from "../../tokens/shape.ts";
import { layoutSpacing, spacing } from "../../tokens/spacing.ts";
import { useReduceMotion } from "../hooks/use-reduce-motion.ts";
import { AppIcon } from "../primitives/app-icon.tsx";
import { AppText } from "../primitives/app-text.tsx";

export const SUCCESS_DURATION_MS = 4000;

export function SuccessMessage({ message, visible, onDismiss, duration = SUCCESS_DURATION_MS, testID }: {
  message: string;
  visible: boolean;
  onDismiss: () => void;
  duration?: number;
  testID?: string;
}) {
  const reduceMotion = useReduceMotion();
  const [opacity] = useState(() => new Animated.Value(0));
  // The latest callback, so a parent rerender does not restart the countdown.
  const dismiss = useRef(onDismiss);

  useEffect(() => {
    dismiss.current = onDismiss;
  });

  useEffect(() => {
    if (!visible) return undefined;

    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);

    const timer = setTimeout(() => dismiss.current(), duration);

    return () => clearTimeout(timer);
  }, [visible, message, duration]);

  useEffect(() => {
    if (!visible) {
      opacity.setValue(0);
      return undefined;
    }

    const fade = Animated.timing(opacity, {
      toValue: 1,
      duration: motionDuration("standard", reduceMotion),
      useNativeDriver: true,
    });

    fade.start();

    return () => fade.stop();
  }, [visible, reduceMotion, opacity]);

  if (!visible) return null;

  return (
    <Animated.View accessibilityLiveRegion="polite" accessible style={[styles.box, { opacity }]} testID={testID}>
      <AppIcon color="success" name="success" size="sm" />
      <AppText color="success" style={styles.text} variant="bodyMedium">
        {message}
      </AppText>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: layoutSpacing.iconGap,
    padding: spacing.sm,
    borderRadius: shapeRoles.input,
    backgroundColor: semanticColors.status.success.surface,
  },
  text: { flex: 1 },
});
