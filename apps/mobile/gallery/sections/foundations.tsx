// Overview, typography, colours and icons: nothing here is interactive.
import { StyleSheet, View } from "react-native";

import { AppIcon, AppText, Divider, StatusBadge, textVariants, useGraphite } from "../../src/ui/components/index.ts";
import { presentMoney } from "../../src/ui/finance/money-presentation.ts";
import { contrastRatio, permittedColorPairs } from "../../src/ui/theme/contrast.ts";
import { semanticColors } from "../../src/ui/theme/semantic-colors.ts";
import { icons, type IconName } from "../../src/ui/tokens/icons.ts";
import { borderWidth, radius } from "../../src/ui/tokens/shape.ts";
import { sizing } from "../../src/ui/tokens/sizing.ts";
import { spacing } from "../../src/ui/tokens/spacing.ts";
import { useGallery } from "../context.ts";
import { Panel, Row } from "../parts.tsx";

export function Overview() {
  const { g } = useGallery();

  return (
    <>
      <AppText>{g("overview.intro")}</AppText>
      <Panel>
        <StatusBadge label={g("overview.green")} tone="positive" />
        <StatusBadge label={g("overview.amber")} tone="warning" />
        <StatusBadge label={g("overview.red")} tone="negative" />
        <StatusBadge label={g("overview.neutral")} tone="neutral" />
      </Panel>
    </>
  );
}

export function Typography() {
  const { g } = useGallery();
  const { translator, format, hideAmounts } = useGraphite();
  const sample = presentMoney({ amount: "24500.00", currency: "EUR", hidden: hideAmounts }, translator, format);
  const isAmount = (variant: string) => variant === "display" || variant === "largeAmount" || variant === "financialAmount";

  return (
    <Panel>
      {textVariants.map((variant) => (
        <View key={variant}>
          <AppText variant="caption">{variant}</AppText>
          {variant === "button" ? (
            <AppText action="secondary" variant="button">{g("typography.sample")}</AppText>
          ) : (
            <AppText accessibilityLabel={isAmount(variant) ? sample.accessibilityText : undefined} variant={variant}>
              {isAmount(variant) ? sample.text : g("typography.sample")}
            </AppText>
          )}
          <Divider />
        </View>
      ))}
    </Panel>
  );
}

const flatten = (node: unknown, path: string): [string, string][] =>
  typeof node === "string" ? [[path, node]] : Object.entries(node as Record<string, unknown>).flatMap(([key, value]) => flatten(value, path ? `${path}.${key}` : key));

export function Colors() {
  const { g } = useGallery();

  return (
    <>
      <Panel>
        {flatten(semanticColors, "").map(([name, value]) => (
          <View key={name} style={styles.swatchRow}>
            <View style={[styles.swatch, { backgroundColor: value }]} />
            <AppText style={styles.grow} variant="secondary">{name}</AppText>
            <AppText variant="caption">{value}</AppText>
          </View>
        ))}
      </Panel>
      <Panel title={g("colors.contrast", { count: permittedColorPairs.length })}>
        {permittedColorPairs.map((pair) => (
          <View key={pair.id} style={styles.swatchRow}>
            <View style={[styles.sample, { backgroundColor: pair.background }]}>
              <AppText style={{ color: pair.foreground }} variant="bodyMedium">Aa</AppText>
            </View>
            <View style={styles.grow}>
              <AppText variant="secondary">{pair.id}</AppText>
              <AppText variant="caption">
                {g("colors.ratio", { ratio: contrastRatio(pair.foreground, pair.background).toFixed(2), minimum: pair.minimum })}
              </AppText>
            </View>
          </View>
        ))}
      </Panel>
    </>
  );
}

export function Icons() {
  return (
    <Panel>
      <Row>
        {(Object.keys(icons) as IconName[]).map((name) => (
          <View key={name} style={styles.icon}>
            <AppIcon name={name} size="lg" />
            <AppText align="center" variant="caption">{name}</AppText>
          </View>
        ))}
      </Row>
    </Panel>
  );
}

const styles = StyleSheet.create({
  swatchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  swatch: { width: spacing.xxl, height: spacing.xxl, borderRadius: radius.small, borderWidth: borderWidth.default, borderColor: semanticColors.border.default },
  sample: { width: sizing.minTarget, height: sizing.minTarget, borderRadius: radius.small, alignItems: "center", justifyContent: "center", borderWidth: borderWidth.default, borderColor: semanticColors.border.default },
  grow: { flex: 1 },
  icon: { width: spacing.max + spacing.md, alignItems: "center", gap: spacing.xxs },
});
