import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { layoutSpacing, spacing } from "../../tokens/spacing.ts";
import type { IconName } from "../../tokens/icons.ts";
import { AppIcon } from "../primitives/app-icon.tsx";
import { AppText } from "../primitives/app-text.tsx";

export function SectionHeader({ title, description, icon, action }: {
  title: string;
  description?: string;
  icon?: IconName;
  // A Button or IconButton, which carries its own label and testID.
  action?: ReactNode;
}) {
  return (
    <View style={styles.row}>
      {icon ? <AppIcon name={icon} /> : null}
      <View style={styles.text}>
        <AppText variant="sectionTitle">{title}</AppText>
        {description ? <AppText variant="helper">{description}</AppText> : null}
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: layoutSpacing.headerGap },
  text: { flex: 1, minWidth: spacing.max * 2, gap: spacing.xxs },
});
