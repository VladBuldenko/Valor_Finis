// LEVEL 1 - primitive Graphite palette. Raw values live ONLY in this file.
// Screens and components must consume semantic roles (theme/semantic-colors.ts),
// never these primitives. Values marked PROPOSED were not part of the approved
// first Graphite palette (PR #148) and need owner sign-off (docs/ux/09).

export const palette = {
  white: "#FFFFFF",
  graphite: {
    50: "#F3F4F6", // approved canvas
    100: "#E7E9ED", // approved divider / tracks / disabled fill
    400: "#747B86", // approved control outline (graphics only, 3:1 - not text)
    600: "#59616D", // approved muted text
    700: "#3D434C", // PROPOSED: secondary text, between muted and ink
    900: "#252930", // approved ink / primary graphite
  },
  green: { 50: "#E6F1EB", 700: "#24694F" }, // 700 approved (goal); 50 PROPOSED tint
  amber: { 50: "#F6EBDD", 700: "#89551F" }, // 700 approved (attention); 50 PROPOSED tint
  red: { 50: "#F7E6E7", 700: "#A63338" }, // 700 approved (danger); 50 PROPOSED tint
  blue: { 50: "#E5EDF5", 700: "#345C85" }, // PROPOSED: informational only
  violet: { 50: "#EEEAF5", 700: "#655093" }, // 700 approved (assistant); 50 PROPOSED tint
} as const;

export type Hex = `#${string}`;

// "rgba(r, g, b, a)" from a primitive and an opacity token. Pure: no I/O.
export function withAlpha(hex: Hex, alpha: number): string {
  if (!/^#[0-9A-Fa-f]{6}$/.test(hex)) {
    throw new RangeError(`withAlpha expects #RRGGBB, got ${hex}`);
  }

  if (!(alpha >= 0 && alpha <= 1)) {
    throw new RangeError(`withAlpha expects 0..1, got ${alpha}`);
  }

  const channel = (offset: number) => parseInt(hex.slice(offset, offset + 2), 16);

  return `rgba(${channel(1)}, ${channel(3)}, ${channel(5)}, ${alpha})`;
}
