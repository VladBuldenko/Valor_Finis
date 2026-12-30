// The system "Reduce Motion" / "Remove animations" preference. Starts as false
// until the platform answers; a change event always wins over that first answer.
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

export function useReduceMotion(): boolean {
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (value: boolean) => {
      changed = true;

      if (mounted) setReduceMotion(value);
    });

    AccessibilityInfo.isReduceMotionEnabled().then(
      (value) => {
        if (mounted && !changed) setReduceMotion(value);
      },
      // The platform could not say: keep the default rather than fail.
      () => {},
    );

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  return reduceMotion;
}
