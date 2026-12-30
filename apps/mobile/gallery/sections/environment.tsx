// Localization, accessibility, privacy and responsive widths.
import { useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";

import {
  AppText, MoneyText, ProgressBar, SelectField, StatusBadge, useGraphite, useReduceMotion,
} from "../../src/ui/components/index.ts";
import { presentMoney } from "../../src/ui/finance/money-presentation.ts";
import { presentProgress } from "../../src/ui/finance/progress-presentation.ts";
import { formatDate, formatPercent } from "../../src/ui/localization/format.ts";
import { formattingRegions } from "../../src/ui/localization/regions.ts";
import { uiScopes } from "../../src/ui/test-ids.ts";
import { semanticColors } from "../../src/ui/theme/semantic-colors.ts";
import { borderWidth } from "../../src/ui/tokens/shape.ts";
import { useGallery, type RegionChoice } from "../context.ts";
import { Panel } from "../parts.tsx";
import { useWidgetDemo } from "../widget-demo.ts";
import { DemoWidget } from "./demo-widget.tsx";

export function Localization() {
  const { g, region, setRegion } = useGallery();
  const demo = useWidgetDemo("goal");
  const { t, translator, format, hideAmounts } = useGraphite();
  const money = (amount: string, currency: string) => presentMoney({ amount, currency, hidden: hideAmounts }, translator, format);

  return (
    <>
      <SelectField
        label={g("locale.region")}
        onChange={(key) => setRegion(key as RegionChoice)}
        options={[{ key: "auto", label: g("locale.auto") }, ...formattingRegions.map((key) => ({ key, label: key }))]}
        testIDScope={uiScopes.gallery.region}
        value={region}
      />
      <Panel title={g("locale.money")}>
        <MoneyText money={money("1234567.89", "EUR")} />
        <MoneyText money={money("-1250.00", "CHF")} />
        <AppText variant="helper">{g("locale.note")}</AppText>
      </Panel>
      <Panel title={g("locale.percent")}>
        <AppText>{hideAmounts ? t("finance.progressHidden") : formatPercent("124.50", format)}</AppText>
      </Panel>
      <Panel title={g("locale.date")}>
        <AppText>{formatDate("2026-12-29", format)}</AppText>
      </Panel>
      <Panel title={g("locale.plurals")}>
        {[1, 2, 5, 21].map((count) => (
          <AppText key={count}>{t("count.accounts", { count })}</AppText>
        ))}
      </Panel>
      <DemoWidget demo={demo} testIDScope={uiScopes.gallery.localizationWidget} />
    </>
  );
}

export function Accessibility() {
  const { g } = useGallery();
  const { fontScale } = useWindowDimensions();
  const reduceMotion = useReduceMotion();

  return (
    <Panel>
      <AppText>{g("a11y.fontScale", { scale: fontScale.toFixed(2) })}</AppText>
      <StatusBadge label={g(reduceMotion ? "a11y.motionOn" : "a11y.motionOff")} tone="informational" />
      <AppText>{g("a11y.targets")}</AppText>
      <AppText>{g("a11y.color")}</AppText>
      <AppText variant="helper">{g("a11y.check")}</AppText>
    </Panel>
  );
}

export function Privacy() {
  const { g } = useGallery();
  const demo = useWidgetDemo("spending", { spending: "exceeded" });
  const { translator, format, hideAmounts } = useGraphite();
  const money = presentMoney({ amount: "24500.00", currency: "EUR", hidden: hideAmounts }, translator, format);
  const progress = presentProgress({ percent: "124.00", status: "exceeded", hidden: hideAmounts }, translator, format);

  return (
    <>
      <AppText>{g("privacy.intro")}</AppText>
      <Panel>
        <MoneyText money={money} size="large" />
        <ProgressBar hiddenLabel={g("demo.groceries")} label={g("demo.groceries")} progress={progress} variant="spending" />
      </Panel>
      <Panel title={g("privacy.spoken")}>
        <AppText variant="secondary">{money.accessibilityText}</AppText>
        <AppText variant="secondary">{progress.accessibilityText}</AppText>
      </Panel>
      <DemoWidget demo={demo} testIDScope={uiScopes.gallery.privacyWidget} />
    </>
  );
}

const widths = ["320", "360", "390", "430"] as const;

export function Responsive() {
  const { g } = useGallery();
  const demo = useWidgetDemo("goal", { goal: "longTitle" });
  const [width, setWidth] = useState<(typeof widths)[number]>("320");

  return (
    <>
      <SelectField
        label={g("responsive.width", { width })}
        onChange={(key) => setWidth(key as (typeof widths)[number])}
        options={widths.map((key) => ({ key, label: `${key} pt` }))}
        testIDScope={uiScopes.gallery.responsive}
        value={width}
      />
      <AppText variant="helper">{g("responsive.note")}</AppText>
      {/* The device's own screen padding is included in the simulated width. */}
      <View style={[styles.frame, { width: Number(width) - 32 }]}>
        <DemoWidget demo={demo} testIDScope={uiScopes.gallery.responsiveWidget} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  frame: { alignSelf: "center", maxWidth: "100%", borderWidth: borderWidth.default, borderStyle: "dashed", borderColor: semanticColors.border.control },
});
