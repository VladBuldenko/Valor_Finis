// 4-point foundation, 8-point rhythm. Named by t-shirt size so a scale change is
// one edit here and callers do not embed numbers.
export const spacing = {
  none: 0,
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
  huge: 48,
  max: 64,
} as const;

export type SpacingToken = keyof typeof spacing;

// Semantic layout roles. Components use these, not raw spacing, so "how far
// apart are two cards" is one decision.
export const layoutSpacing = {
  screenHorizontal: spacing.md,
  screenVertical: spacing.md,
  section: spacing.xl,
  cardPadding: spacing.md,
  financialCardPadding: spacing.lg,
  cardGap: spacing.sm,
  formField: spacing.md,
  buttonGap: spacing.xs,
  iconGap: spacing.xs,
  listItemGap: spacing.xs,
  headerGap: spacing.sm,
  modalPadding: spacing.xl,
  // Extra clearance so the last control stays reachable above the floating
  // navigation (floating nav height + its bottom margin + this gap). Safe-area
  // insets are ADDED at runtime from react-native-safe-area-context.
  bottomNavigationClearance: spacing.md,
  safeAreaMinimum: spacing.xs,
} as const;
