// One choice from a list: a field that opens a bottom sheet. Options are keyed
// by a stable value; automation ids are opaque instance keys, never that value
// or a position. A choice is reported once, and only for an option that is on
// offer at that moment: not while disabled or loading, not after it was removed.
import { useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { interactionStates } from "../../theme/graphite.ts";
import { semanticColors } from "../../theme/semantic-colors.ts";
import { borderWidth, shapeRoles } from "../../tokens/shape.ts";
import { sizing } from "../../tokens/sizing.ts";
import { layoutSpacing, spacing } from "../../tokens/spacing.ts";
import { optionTestId, scopeTestId, type TestIdScope } from "../../test-ids.ts";
import { sessionInstanceKeys } from "../../testing/session-instance-keys.ts";
import { LoadingState } from "../feedback/loading-state.tsx";
import type { ViewRef } from "../hooks/refs.ts";
import { useLive } from "../hooks/use-live.ts";
import { BottomSheet } from "../overlays/bottom-sheet.tsx";
import { AppIcon } from "../primitives/app-icon.tsx";
import { AppText } from "../primitives/app-text.tsx";
import { useGraphite } from "../providers/graphite-provider.tsx";
import { FieldFrame } from "./field-frame.tsx";

export type SelectOption = { readonly key: string; readonly label: string; readonly description?: string };

export function SelectField({
  label, value, options, onChange, placeholder, helper, error, required = false, disabled = false, loading = false, testIDScope,
}: {
  label: string;
  // The key of the chosen option, or null.
  value: string | null;
  options: readonly SelectOption[];
  onChange: (key: string) => void;
  placeholder?: string;
  helper?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  loading?: boolean;
  testIDScope: TestIdScope;
}) {
  const { t } = useGraphite();
  const [open, setOpen] = useState(false);
  const trigger = useRef<ViewRef>(null);
  const selected = options.find((option) => option.key === value);
  const shown = selected?.label ?? placeholder ?? t("select.placeholder");
  const visible = open && !disabled;
  const liveRef = useLive({ visible, disabled, loading, options, onChange });

  // Forget the open list, or it would come back by itself when enabled again.
  if (open && disabled) setOpen(false);

  const choose = (key: string) => {
    const now = liveRef.current;

    if (!now?.visible || now.loading || !now.options.some((option) => option.key === key)) return;

    // Closed as of now: a second tap in the same frame finds nothing to choose.
    liveRef.current = { ...now, visible: false };
    setOpen(false);
    now.onChange(key);
  };

  return (
    <FieldFrame error={error} helper={helper} label={label} required={required}>
      <Pressable
        accessibilityHint={error ?? helper}
        accessibilityLabel={required ? t("field.requiredLabel", { label }) : label}
        accessibilityRole="button"
        accessibilityState={{ disabled, expanded: visible }}
        accessibilityValue={{ text: shown }}
        disabled={disabled}
        onPress={() => {
          if (!liveRef.current?.disabled) setOpen(true);
        }}
        ref={trigger}
        style={({ pressed }) => [
          styles.trigger,
          error ? styles.invalid : null,
          disabled ? styles.disabled : null,
          pressed ? { opacity: interactionStates.pressed.opacity } : null,
        ]}
        testID={testIDScope ? scopeTestId(testIDScope, "open") : undefined}
      >
        <AppText color={disabled || !selected ? "muted" : "primary"} style={styles.flex}>
          {shown}
        </AppText>
        <AppIcon color={disabled ? "disabled" : "secondary"} name="chevron" size="sm" />
      </Pressable>

      <BottomSheet onClose={() => setOpen(false)} returnFocusRef={trigger} testIDScope={testIDScope} title={label} visible={visible}>
        {loading ? (
          <LoadingState compact testIDScope={testIDScope} />
        ) : options.length === 0 ? (
          <AppText color="secondary">{t("select.empty")}</AppText>
        ) : (
          options.map((option) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: option.key === value }}
              key={option.key}
              onPress={() => choose(option.key)}
              style={({ pressed }) => [
                styles.option,
                option.key === value ? styles.selected : null,
                pressed ? { opacity: interactionStates.pressed.opacity } : null,
              ]}
              testID={testIDScope ? optionTestId(testIDScope, sessionInstanceKeys.keyFor("select_option", option.key, testIDScope)) : undefined}
            >
              <View style={styles.flex}>
                <AppText variant={option.key === value ? "bodyMedium" : "body"}>{option.label}</AppText>
                {option.description ? <AppText variant="helper">{option.description}</AppText> : null}
              </View>
              {option.key === value ? <AppIcon name="check" size="sm" /> : null}
            </Pressable>
          ))
        )}
      </BottomSheet>
    </FieldFrame>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: layoutSpacing.iconGap,
    minHeight: sizing.control.comfortableHeight,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: shapeRoles.input,
    borderWidth: borderWidth.default,
    borderColor: semanticColors.border.control,
    backgroundColor: semanticColors.surface.default,
  },
  invalid: { borderWidth: borderWidth.focus, borderColor: semanticColors.status.error.foreground },
  disabled: { backgroundColor: semanticColors.action.disabled.background, borderColor: semanticColors.border.default },
  flex: { flex: 1 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: layoutSpacing.iconGap,
    minHeight: sizing.minTarget,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: shapeRoles.input,
  },
  selected: { backgroundColor: semanticColors.background.primary },
});
