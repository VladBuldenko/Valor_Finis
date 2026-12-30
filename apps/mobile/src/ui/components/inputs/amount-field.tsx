// Amount entry. The typed text is passed through unchanged: no filtering, no
// truncation, no conversion and no number parsing. It only explains what is
// wrong with an entry; the caller's validator still decides what is accepted,
// and its `error` takes precedence.
import { useState, type Ref } from "react";
import { StyleSheet, View, type TextInputProps } from "react-native";

import { analyzeAmount, type AmountState } from "../../finance/amount-input.ts";
import { formatDecimal } from "../../localization/format.ts";
import { scopeTestId, type TestIdScope } from "../../test-ids.ts";
import { spacing } from "../../tokens/spacing.ts";
import { IconButton } from "../actions/icon-button.tsx";
import type { TextInputRef } from "../hooks/refs.ts";
import { useLive } from "../hooks/use-live.ts";
import { AppText } from "../primitives/app-text.tsx";
import { useGraphite } from "../providers/graphite-provider.tsx";
import { TextField } from "./text-field.tsx";

const messages = {
  invalid: "amount.errorInvalid",
  ambiguous: "amount.errorAmbiguous",
  too_many_decimals: "amount.errorDecimals",
  too_long: "amount.errorTooLong",
  incomplete: "amount.errorIncomplete",
} as const satisfies Partial<Record<AmountState, string>>;

export function AmountField({
  label, value, onChangeText, currency, helper, error, required, disabled, readOnly, onBlur, onSubmitEditing, returnKeyType,
  testID, testIDScope, ref,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  // The ISO code the amount is in. Never converted and never guessed.
  currency: string;
  helper?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  onBlur?: TextInputProps["onBlur"];
  onSubmitEditing?: TextInputProps["onSubmitEditing"];
  returnKeyType?: TextInputProps["returnKeyType"];
  // Two controls, two ids: the input itself, and the scope of its Clear button.
  testID: string;
  testIDScope: TestIdScope;
  ref?: Ref<TextInputRef>;
}) {
  const { t, format } = useGraphite();
  const [left, setLeft] = useState(false);
  const { state } = analyzeAmount(value);
  const example = `12${formatDecimal("1.5", format)?.includes(",") ? "," : "."}50`;
  // "12," is normal while typing; it is only a problem once the field is left.
  const problem = state === "empty" || state === "valid" || (state === "incomplete" && !left) ? undefined : messages[state];
  const clearable = value !== "" && !disabled && !readOnly;
  const liveRef = useLive({ clearable, onChangeText });

  return (
    <TextField
      accessibilityLabel={t("amount.label", { label, currency })}
      disabled={disabled}
      error={error ?? (problem ? t(problem, { example }) : undefined)}
      helper={helper}
      inputMode="decimal"
      label={label}
      onBlur={(event) => {
        setLeft(true);
        onBlur?.(event);
      }}
      onChangeText={onChangeText}
      onFocus={() => setLeft(false)}
      onSubmitEditing={onSubmitEditing}
      placeholder={example}
      readOnly={readOnly}
      ref={ref}
      required={required}
      returnKeyType={returnKeyType}
      testID={testID}
      trailing={
        <>
          {/* Without the clear button the code is last, and keeps the field's inner padding. */}
          <View style={clearable ? undefined : styles.last}>
            <AppText accessibilityElementsHidden color="secondary" importantForAccessibility="no-hide-descendants" variant="bodyMedium">
              {currency}
            </AppText>
          </View>
          {clearable ? (
            <IconButton
              accessibilityLabel={t("action.clear")}
              icon="close"
              onPress={() => {
                if (liveRef.current?.clearable) liveRef.current.onChangeText("");
              }}
              testID={testIDScope ? scopeTestId(testIDScope, "clear") : undefined}
            />
          ) : null}
        </>
      }
      value={value}
    />
  );
}

const styles = StyleSheet.create({
  last: { paddingRight: spacing.xs },
});
