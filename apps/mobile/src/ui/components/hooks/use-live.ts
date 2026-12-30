// The values of the latest committed render, for a press that may arrive late:
// a second tap in the same frame, or a tap on an overlay that is still closing.
// null once the component is unmounted. Read it in handlers, never while rendering.
import { useLayoutEffect, useRef, type RefObject } from "react";

export function useLive<T>(value: T): RefObject<T | null> {
  const live = useRef<T | null>(null);

  useLayoutEffect(() => {
    live.current = value;

    return () => {
      live.current = null;
    };
  });

  return live;
}
