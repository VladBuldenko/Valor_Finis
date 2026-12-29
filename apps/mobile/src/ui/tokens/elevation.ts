import { palette } from "./colors.ts";

// Restrained elevation. iOS reads the shadow* fields, Android reads
// `elevation`; each platform ignores the other's fields, so one object serves
// both. Shadow colour is the Graphite ink, never pure black. Flat is the
// default: Graphite separates surfaces with tone and spacing first.
export type ElevationSpec = {
  readonly shadowColor: string;
  readonly shadowOffset: { readonly width: number; readonly height: number };
  readonly shadowOpacity: number;
  readonly shadowRadius: number;
  readonly elevation: number;
};

const ink = palette.graphite[900];

const level = (height: number, opacity: number, radius: number, androidElevation: number): ElevationSpec => ({
  shadowColor: ink,
  shadowOffset: { width: 0, height },
  shadowOpacity: opacity,
  shadowRadius: radius,
  elevation: androidElevation,
});

export const elevation = {
  flat: level(0, 0, 0, 0),
  surface: level(1, 0.04, 2, 1),
  elevated: level(4, 0.08, 12, 3),
  floating: level(8, 0.12, 20, 8),
  overlay: level(12, 0.16, 28, 16),
} as const;

export type ElevationLevel = keyof typeof elevation;
