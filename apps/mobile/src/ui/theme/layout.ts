import { windowBreakpoints } from "../tokens/sizing.ts";
import type { WindowSizeClass } from "./types.ts";

// Material 3 window size classes from a logical width. Input comes from
// useWindowDimensions().width at the call site; nothing here reads a device.
export function windowSizeClass(width: number): WindowSizeClass {
  if (!Number.isFinite(width) || width < 0) {
    throw new RangeError(`windowSizeClass expects a non-negative width, got ${width}`);
  }

  if (width < windowBreakpoints.medium) {
    return "compact";
  }

  return width < windowBreakpoints.expanded ? "medium" : "expanded";
}

export const isNarrowWidth = (width: number): boolean => width < windowBreakpoints.narrow;

// Cards stay in one column below `medium`; a future tablet layout decides its
// own column count from this class, not from a hardcoded device width.
export const columnsFor = (sizeClass: WindowSizeClass): 1 | 2 => (sizeClass === "compact" ? 1 : 2);
