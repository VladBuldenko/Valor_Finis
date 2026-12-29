// Interaction and icon sizing. 48 x 48 is the product minimum for every touch
// target (above the WCAG 2.2 AA 24 px floor and Apple's 44 pt guidance) with 8
// units between neighbours. A visual can be smaller than its target; the target
// is extended with padding or hitSlop, never beyond the neighbour.
export const sizing = {
  minTarget: 48,
  targetGap: 8,
  control: { minHeight: 48, comfortableHeight: 52 },
  icon: { xs: 16, sm: 20, md: 24, lg: 32, xl: 48 },
  floatingNavigation: { height: 64, horizontalMargin: 16, bottomMargin: 12 },
  // Readable line length / content width cap for medium and expanded windows.
  contentMaxWidth: 640,
  progressBarHeight: 8,
} as const;

export type IconSize = keyof typeof sizing.icon;

// Window size classes follow Material 3 (compact < 600, medium < 840, expanded)
// measured in logical units from useWindowDimensions().width, never from a
// device model. `narrow` is the <360 band that small phones fall into; layouts
// must still work below it because text can be scaled to 200%.
export const windowBreakpoints = { narrow: 360, medium: 600, expanded: 840 } as const;
