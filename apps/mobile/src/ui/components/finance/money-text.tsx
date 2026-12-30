// Draws a MoneyPresentation from presentMoney(). It calculates and formats
// nothing. Privacy mode is enforced here even if the presentation was built
// without it, including the colour, which could otherwise tell something.
import { StyleSheet, type TextStyle } from "react-native";

import { HIDDEN_VALUE, type MoneyPresentation } from "../../finance/money-presentation.ts";
import { semanticColors } from "../../theme/semantic-colors.ts";
import { AppText, type AppTextVariant } from "../primitives/app-text.tsx";
import { useGraphite } from "../providers/graphite-provider.tsx";

// Colour carries meaning, not sign: a negative number is not automatically red.
export type MoneyTone = keyof typeof semanticColors.finance;
export type MoneySize = "small" | "medium" | "large" | "display";

const sizes: Record<MoneySize, AppTextVariant> = {
  small: "bodyMedium",
  medium: "financialAmount",
  large: "largeAmount",
  display: "display",
};

export function MoneyText({ money, tone = "neutral", size = "medium", align, testID }: {
  money: MoneyPresentation;
  tone?: MoneyTone;
  size?: MoneySize;
  align?: "left" | "center" | "right";
  testID?: string;
}) {
  const { t, hideAmounts } = useGraphite();
  const hidden = hideAmounts || money.kind === "hidden";
  const color = !hidden && money.kind === "value" ? tones[tone] : hidden ? tones.neutral : tones.unavailable;

  return (
    <AppText
      accessibilityLabel={hidden ? t("finance.hidden") : money.accessibilityText}
      align={align}
      isAmount
      style={[color, tones.fits]}
      testID={testID}
      variant={sizes[size]}
    >
      {hidden ? HIDDEN_VALUE : money.text}
    </AppText>
  );
}

const tones = StyleSheet.create({
  ...(Object.fromEntries(Object.entries(semanticColors.finance).map(([name, color]) => [name, { color }])) as Record<MoneyTone, TextStyle>),
  unavailable: { color: semanticColors.text.muted },
  // In a row, the amount may use the whole line but never more.
  fits: { flexShrink: 1, maxWidth: "100%" },
});
