import { StyleSheet, View } from "react-native";

import { semanticColors } from "../../theme/semantic-colors.ts";
import { borderWidth } from "../../tokens/shape.ts";

// Decorative only: never the single boundary of a control.
export function Divider() {
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.line} />;
}

const styles = StyleSheet.create({
  line: { height: borderWidth.default, alignSelf: "stretch", backgroundColor: semanticColors.border.default },
});
