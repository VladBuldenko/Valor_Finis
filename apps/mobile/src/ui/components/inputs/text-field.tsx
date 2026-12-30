// A controlled text input with its label, helper and error. It never logs,
// stores or rewrites what is typed.
import { useState, type ReactNode, type Ref } from "react";
import { StyleSheet, TextInput, View, type TextInputProps, type TextStyle } from "react-native";

import { typeMetrics } from "../../theme/graphite.ts";
import { semanticColors } from "../../theme/semantic-colors.ts";
import { borderWidth, shapeRoles } from "../../tokens/shape.ts";
import { sizing } from "../../tokens/sizing.ts";
import { spacing } from "../../tokens/spacing.ts";
import type { TextInputRef } from "../hooks/refs.ts";
import { useGraphite } from "../providers/graphite-provider.tsx";
import { FieldFrame } from "./field-frame.tsx";

export type TextFieldProps = Pick<
  TextInputProps,
  | "autoCapitalize" | "autoComplete" | "autoCorrect" | "inputMode" | "keyboardType" | "returnKeyType" | "secureTextEntry"
  | "placeholder" | "onSubmitEditing" | "onBlur" | "onFocus"
> & {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  helper?: string;
  // The message to show; its presence makes the field invalid.
  error?: string;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  multiline?: boolean;
  // Only when the visible label is not enough for a screen reader.
  accessibilityLabel?: string;
  // Inside the border, after the text (a unit, a clear button).
  trailing?: ReactNode;
  testID?: string;
  ref?: Ref<TextInputRef>;
};

export function TextField({
  label, value, onChangeText, helper, error, required = false, disabled = false, readOnly = false, multiline = false,
  accessibilityLabel, trailing, testID, ref, onBlur, onFocus, ...input
}: TextFieldProps) {
  const { t } = useGraphite();
  const [focused, setFocused] = useState(false);
  const name = accessibilityLabel ?? label;
  const ring = error || focused ? borderWidth.focus : borderWidth.default;
  const borderColor = error
    ? semanticColors.status.error.foreground
    : focused ? semanticColors.border.focused : semanticColors.border.control;

  return (
    <FieldFrame error={error} helper={helper} label={label} required={required}>
      <View
        style={[
          styles.box,
          multiline ? styles.tall : null,
          { borderWidth: ring, borderColor, paddingLeft: spacing.sm - ring, paddingRight: (trailing ? spacing.xxs : spacing.sm) - ring },
          readOnly ? styles.readOnly : null,
          disabled ? styles.disabled : null,
        ]}
      >
        <TextInput
          {...input}
          accessibilityHint={error ?? helper}
          accessibilityLabel={required ? t("field.requiredLabel", { label: name }) : name}
          accessibilityState={{ disabled }}
          editable={!disabled && !readOnly}
          multiline={multiline}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          onChangeText={onChangeText}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          placeholderTextColor={semanticColors.text.muted}
          ref={ref}
          style={[styles.input, multiline ? styles.multiline : null, disabled ? styles.disabledText : null]}
          testID={testID}
          value={value}
        />
        {trailing}
      </View>
    </FieldFrame>
  );
}

const { fontSize, fontWeight } = typeMetrics("body");

const styles = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: sizing.control.comfortableHeight,
    borderRadius: shapeRoles.input,
    backgroundColor: semanticColors.surface.default,
  },
  tall: { alignItems: "flex-start" },
  readOnly: { backgroundColor: semanticColors.surface.sunken, borderColor: semanticColors.border.default },
  disabled: { backgroundColor: semanticColors.action.disabled.background, borderColor: semanticColors.border.default },
  // No lineHeight: on iOS it shifts a single-line input's text off centre.
  input: {
    flex: 1,
    minWidth: 0,
    fontSize,
    fontWeight: fontWeight as TextStyle["fontWeight"],
    color: semanticColors.text.primary,
    paddingVertical: spacing.sm,
  },
  multiline: { minHeight: spacing.max + spacing.xl, textAlignVertical: "top" },
  disabledText: { color: semanticColors.action.disabled.foreground },
});
