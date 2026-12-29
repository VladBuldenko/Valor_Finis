// COMPATIBILITY FACADE for the first Graphite pass (PR #148). It is derived from the
// token modules and holds no value of its own, so there is still ONE source of truth.
// New code imports tokens and the theme directly (see ui/index.ts); this export stays
// until nothing imports it.
import { semanticColors as c } from "./theme/semantic-colors.ts";
import { palette } from "./tokens/colors.ts";
import { radius } from "./tokens/shape.ts";
import { sizing } from "./tokens/sizing.ts";
import { spacing } from "./tokens/spacing.ts";
import { typographyRoles } from "./tokens/typography.ts";

export const graphite = {
  color: {
    canvas: c.background.primary,
    surface: c.surface.default,
    ink: c.text.primary,
    muted: c.text.muted,
    divider: c.border.default,
    outline: c.border.control,
    goal: c.finance.savings,
    attention: c.finance.attention,
    danger: c.status.error.foreground,
    assistant: c.accent.assistant.foreground,
  },
  space: [spacing.none, spacing.xxs, spacing.xs, spacing.sm, spacing.md, spacing.lg, spacing.xl, spacing.xxl],
  radius: { control: radius.control, card: radius.card, floatingNav: radius.card },
  type: {
    caption: typographyRoles.caption.fontSize,
    body: typographyRoles.body.fontSize,
    title: typographyRoles.sectionTitle.fontSize,
    heading: typographyRoles.screenTitle.fontSize,
    amount: typographyRoles.displayAmount.fontSize,
  },
  minTarget: sizing.minTarget,
  controlGap: sizing.targetGap,
} as const;

// Re-exported so existing imports of the primitive palette keep working.
export { palette };
