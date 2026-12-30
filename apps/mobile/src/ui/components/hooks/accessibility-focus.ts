// Screen-reader focus for overlays: into the overlay when it opens, back to the
// control that opened it when it closes.
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { AccessibilityInfo, Platform } from "react-native";

import type { TextRef, ViewRef } from "./refs.ts";
import { useLive } from "./use-live.ts";

type Focusable = RefObject<ViewRef | null> | RefObject<TextRef | null>;

export function moveAccessibilityFocus(ref: Focusable): void {
  if (ref.current) {
    AccessibilityInfo.sendAccessibilityEvent(ref.current as ViewRef, "focus");
  }
}

// iOS reports the end of the closing animation (Modal onDismiss), so the time is
// only a safety net there. Android reports nothing: wait out its animation.
const returnDelay = () => (Platform.OS === "ios" ? 1000 : 350);

// A screen reader has one focus, so this is shared by all overlays: which of them
// are open, in the order they opened, and the one return that may be pending.
let opened = 0;
const open = new Set<number>();
let cancelPending: (() => void) | null = null;

// Returns the handler for Modal's onDismiss. Focus goes back once per closing,
// unless an overlay opened after this one (it owns the focus now), this one was
// opened again or unmounted, or the opener no longer exists; then nothing is
// sent and the platform chooses.
export function useReturnFocus(visible: boolean, returnTo?: RefObject<ViewRef | null>): () => void {
  const target = useLive(returnTo);
  const order = useRef(0);
  const wasVisible = useRef(visible);
  const finish = useRef<(() => void) | null>(null);

  // Before any passive effect, so an overlay closing in the same update sees it.
  useLayoutEffect(() => {
    if (!visible) return undefined;

    const mine = (opened += 1);

    order.current = mine;
    open.add(mine);
    cancelPending?.();

    return () => {
      open.delete(mine);
    };
  }, [visible]);

  useEffect(() => {
    const closed = wasVisible.current && !visible;

    wasVisible.current = visible;

    if (!closed || [...open].some((other) => other > order.current)) return undefined;

    const cancel = () => {
      clearTimeout(timer);
      finish.current = null;
      if (cancelPending === cancel) cancelPending = null;
    };
    const run = () => {
      cancel();
      if (target.current) moveAccessibilityFocus(target.current);
    };
    const timer = setTimeout(run, returnDelay());

    cancelPending?.();
    cancelPending = cancel;
    finish.current = run;

    return cancel;
  }, [visible, target]);

  return useCallback(() => finish.current?.(), []);
}
