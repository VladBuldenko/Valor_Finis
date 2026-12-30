// A decision that needs a second look. Cancel is always offered and gets focus;
// the backdrop does not dismiss.
//
// One confirm locks the operation, so it cannot be sent twice. What ends the lock
// depends on what `onConfirm` returns:
//   a promise          only its settling, either way. Until then the dialog is
//                      busy: no second confirm, and no Cancel, Back or escape,
//                      which would look like a cancellation but stop nothing.
//                      This survives the owner closing and reopening the dialog.
//   false, or a throw  at once: nothing was started
//   anything else      closing the dialog, or `loading` going back to false. The
//                      dialog cannot know more, so prefer returning the promise.
// `loading` adds to this and never shortens it.
//
// The dialog looks at a returned promise only to learn that it ended. The error
// stays with the owner, who must handle and show it: nothing is reported from
// here, and because the promise is observed the runtime does not report it either.
//
// A press belongs to the OPENING it was made for. A handler or a touch left over
// from an earlier opening does nothing, even if that opening was for the same
// operation. A new opening starts when `visible` becomes true, or when
// `operationKey` changes while visible. Any other rerender keeps the opening.
//
// The lock lives as long as this component. After an unmount, and between two
// dialogs, the feature protects its operation (idempotency key, mutation state).
import { useEffect, useRef, useState, type RefObject } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";

import { semanticColors } from "../../theme/semantic-colors.ts";
import { elevation } from "../../tokens/elevation.ts";
import { shapeRoles } from "../../tokens/shape.ts";
import { sizing } from "../../tokens/sizing.ts";
import { layoutSpacing } from "../../tokens/spacing.ts";
import { scopeTestId, type TestIdScope } from "../../test-ids.ts";
import { Button } from "../actions/button.tsx";
import { moveAccessibilityFocus, useReturnFocus } from "../hooks/accessibility-focus.ts";
import type { ViewRef } from "../hooks/refs.ts";
import { useLive } from "../hooks/use-live.ts";
import { useReduceMotion } from "../hooks/use-reduce-motion.ts";
import { AppText } from "../primitives/app-text.tsx";
import { useGraphite } from "../providers/graphite-provider.tsx";

type Operation = string | undefined;

const NONE: ReadonlySet<Operation> = new Set();

const isPromise = (value: unknown): value is PromiseLike<unknown> =>
  typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";

export function ConfirmDialog({
  visible, title, description, confirmLabel, cancelLabel, onConfirm, onCancel, destructive = false, loading = false, disabled = false,
  operationKey, returnFocusRef, testIDScope,
}: {
  visible: boolean;
  title: string;
  description?: string;
  // Say what will happen ("Delete"), not "OK".
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void | false | Promise<unknown>;
  onCancel: () => void;
  destructive?: boolean;
  loading?: boolean;
  disabled?: boolean;
  // Which operation this is, when ONE mounted dialog serves several (one per list
  // row, or save and delete). Without it every opening is the same operation.
  // Only compared: never shown, logged or put in a testID.
  operationKey?: string;
  returnFocusRef?: RefObject<ViewRef | null>;
  testIDScope: TestIdScope;
}) {
  const { t } = useGraphite();
  const reduceMotion = useReduceMotion();
  const cancel = useRef<ViewRef>(null);
  const wasLoading = useRef(loading);
  // Counted while rendering, so the handlers made in this render know their own
  // opening. Not a ref: a render that React throws away must not count.
  const [opening, setOpening] = useState({ id: 0, visible, operationKey });
  const shownOpening = useRef(visible ? opening.id : null);
  // Operations whose promise has not settled, for drawing.
  const [pending, setPending] = useState<ReadonlySet<Operation>>(NONE);
  // The same and the ones that returned no promise, up to date within a frame.
  const locksRef = useRef(new Map<Operation, "promise" | "call">());
  const busy = loading || pending.has(operationKey);
  const liveRef = useLive({ opening: opening.id, visible, busy, disabled, operationKey, onConfirm, onCancel });
  const returnFocus = useReturnFocus(visible, returnFocusRef);

  if (opening.visible !== visible || opening.operationKey !== operationKey) {
    setOpening({ id: visible ? opening.id + 1 : opening.id, visible, operationKey });
  }

  // Modal reports onShow only when it appears. If the operation changes while it
  // is visible, the focused button is replaced, so the focus is set here.
  useEffect(() => {
    const before = shownOpening.current;

    shownOpening.current = visible ? opening.id : null;
    if (visible && before !== null && before !== opening.id) moveAccessibilityFocus(cancel);
  }, [visible, opening.id]);

  useEffect(() => {
    if (!visible || (wasLoading.current && !loading)) {
      for (const [operation, kind] of locksRef.current) {
        if (kind === "call") locksRef.current.delete(operation);
      }
    }

    wasLoading.current = loading;
  }, [visible, loading]);

  const confirm = () => {
    const now = liveRef.current;
    const locks = locksRef.current;

    if (!now?.visible || now.opening !== opening.id || now.busy || now.disabled || locks.has(now.operationKey)) return;

    const operation = now.operationKey;
    let outcome: unknown = false;

    locks.set(operation, "call");

    try {
      outcome = now.onConfirm();
    } finally {
      if (outcome === false) locks.delete(operation);
    }

    if (!isPromise(outcome)) return;

    locks.set(operation, "promise");
    setPending((current) => new Set(current).add(operation));

    // The button works again only once the end is DRAWN (`busy` above), so an
    // owner that closes the dialog in the same update is not given a live button.
    const end = () => {
      locks.delete(operation);
      setPending((current) => new Set([...current].filter((other) => other !== operation)));
    };

    // Both outcomes are taken here, so no derived promise is left to reject.
    // After an unmount `end` changes nothing that is still used.
    outcome.then(end, end);
  };

  const dismiss = () => {
    const now = liveRef.current;

    if (!now?.visible || now.opening !== opening.id || now.busy || locksRef.current.get(now.operationKey) === "promise") return;

    now.onCancel();
  };

  return (
    <Modal
      animationType={reduceMotion ? "none" : "fade"}
      onDismiss={returnFocus}
      onRequestClose={dismiss}
      onShow={() => moveAccessibilityFocus(cancel)}
      statusBarTranslucent
      transparent
      visible={visible}
    >
      <View style={styles.root}>
        <View
          accessibilityViewIsModal
          onAccessibilityEscape={dismiss}
          style={styles.dialog}
          testID={testIDScope ? scopeTestId(testIDScope, "sheet") : undefined}
        >
          <ScrollView contentContainerStyle={styles.body} style={styles.scroll}>
            <AppText variant="sectionTitle">{title}</AppText>
            {description ? <AppText color="secondary">{description}</AppText> : null}
          </ScrollView>
          {/* Keyed by the opening: a Pressable calls the handler it has when the
              finger lifts, so a touch must not carry over to the next opening. */}
          <Button
            disabled={busy}
            fullWidth
            key={`cancel-${opening.id}`}
            label={cancelLabel ?? t("action.cancel")}
            onPress={dismiss}
            ref={cancel}
            testID={testIDScope ? scopeTestId(testIDScope, "cancel") : undefined}
            variant="secondary"
          />
          <Button
            disabled={disabled}
            fullWidth
            key={`confirm-${opening.id}`}
            label={confirmLabel}
            loading={busy}
            onPress={confirm}
            testID={testIDScope ? scopeTestId(testIDScope, "confirm") : undefined}
            variant={destructive ? "destructive" : "primary"}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "center", padding: layoutSpacing.modalPadding, backgroundColor: semanticColors.overlay.backdrop },
  dialog: {
    width: "100%",
    maxWidth: sizing.contentMaxWidth,
    maxHeight: "90%",
    alignSelf: "center",
    gap: layoutSpacing.buttonGap,
    padding: layoutSpacing.modalPadding,
    borderRadius: shapeRoles.card,
    backgroundColor: semanticColors.surface.elevated,
    ...elevation.overlay,
  },
  scroll: { flexGrow: 0 },
  body: { gap: layoutSpacing.listItemGap },
});
