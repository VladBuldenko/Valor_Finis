// Typography. System fonts only: San Francisco on iOS and Roboto on Android
// already cover Latin and Cyrillic (en, de, uk, ru) and honour Dynamic Type and
// the Android font scale. No custom font is bundled, so none can fail to load.
// `fontFamily` is deliberately undefined: React Native then uses the system font.
export const fontFamily = { system: undefined } as const;

export type FontWeight = "400" | "500" | "600" | "700";

// Which semantic text colour a role uses by default (resolved in theme/).
export type TextColorRole = "primary" | "secondary" | "muted" | "inverse" | "error" | "success" | "warning" | "info";
// "action": the colour depends on the button variant; see theme/buttons.ts.
export type RoleColor = TextColorRole | "action";

export type TypographyRoleSpec = {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontWeight: FontWeight;
  readonly letterSpacing: number;
  readonly color: RoleColor;
  // Financial numerals line up in columns when the platform font supports it.
  readonly tabularNumerals: boolean;
};

const role = (
  fontSize: number,
  lineHeight: number,
  fontWeight: FontWeight,
  color: RoleColor,
  extra: { letterSpacing?: number; tabularNumerals?: boolean } = {},
): TypographyRoleSpec => ({
  fontSize,
  lineHeight,
  fontWeight,
  letterSpacing: extra.letterSpacing ?? 0,
  color,
  tabularNumerals: extra.tabularNumerals ?? false,
});

// Sizes keep the approved first scale (12 / 16 / 20 / 27 / 38). Every line height
// is >= 1.2 x size (tested; displayAmount is the tightest at 1.21) so Cyrillic
// ascenders are not clipped. Rendering on a device is not verified.
export const typographyRoles = {
  displayAmount: role(38, 46, "700", "primary", { letterSpacing: -0.5, tabularNumerals: true }),
  largeAmount: role(30, 38, "700", "primary", { letterSpacing: -0.3, tabularNumerals: true }),
  amount: role(20, 28, "600", "primary", { tabularNumerals: true }),
  screenTitle: role(27, 34, "700", "primary", { letterSpacing: -0.2 }),
  sectionTitle: role(20, 26, "600", "primary"),
  cardTitle: role(17, 24, "600", "primary"),
  subtitle: role(16, 22, "500", "secondary"),
  body: role(16, 24, "400", "primary"),
  bodyEmphasized: role(16, 24, "600", "primary"),
  secondary: role(14, 20, "400", "secondary"),
  caption: role(12, 16, "400", "muted", { letterSpacing: 0.2 }),
  label: role(14, 20, "500", "secondary"),
  button: role(16, 24, "600", "action"),
  error: role(14, 20, "500", "error"),
  badge: role(12, 16, "600", "primary", { letterSpacing: 0.2 }),
} as const;

export type TypographyRole = keyof typeof typographyRoles;

// Font-scaling policy. Scaling is never disabled globally. `unscaled` is empty on
// purpose: an exception needs an owner-reviewed reason and an entry here.
// `maxMultiplier` caps only chrome whose box cannot grow (tab labels, badges).
export const fontScalingPolicy = {
  default: "scale-with-system",
  unscaled: [] as readonly TypographyRole[],
  maxMultiplier: { badge: 1.3, caption: 1.6 } as const,
} as const;
