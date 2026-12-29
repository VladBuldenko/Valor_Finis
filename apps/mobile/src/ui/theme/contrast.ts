// WCAG 2.2 relative luminance and contrast ratio (SC 1.4.3 / 1.4.11), plus the
// list of colour pairs the design system PERMITS. Anything not listed is not
// approved: add the pair and let the unit test prove the ratio first.
import { semanticColors } from "./semantic-colors.ts";

const channel = (value: number): number => {
  const v = value / 255;

  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

export function relativeLuminance(hex: string): number {
  if (!/^#[0-9A-Fa-f]{6}$/.test(hex)) {
    throw new RangeError("relativeLuminance expects #RRGGBB");
  }

  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16)));

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(foreground: string, background: string): number {
  const [light, dark] = [relativeLuminance(foreground), relativeLuminance(background)].sort((a, b) => b - a);

  return (light + 0.05) / (dark + 0.05);
}

export type ColorPair = {
  readonly id: string;
  // Semantic role paths, e.g. "finance.expense" on "surface.default". Pairs are
  // tied to ROLES, so changing the value behind one role cannot go untested just
  // because another role currently has the same value.
  readonly foregroundRole: string;
  readonly backgroundRole: string;
  readonly foreground: string;
  readonly background: string;
  // 4.5 normal text, 3 large text and meaningful graphics / control boundaries.
  readonly minimum: 3 | 4.5;
  readonly usage: string;
};

export function colorOfRole(role: string): string {
  const value = role.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], semanticColors);

  if (typeof value !== "string") {
    throw new RangeError("unknown semantic colour role");
  }

  return value;
}

const pair = (id: string, foregroundRole: string, backgroundRole: string, minimum: 3 | 4.5, usage: string): ColorPair => ({
  id,
  foregroundRole,
  backgroundRole,
  foreground: colorOfRole(foregroundRole),
  background: colorOfRole(backgroundRole),
  minimum,
  usage,
});

const pages = [
  ["canvas", "background.primary"],
  ["card", "surface.default"],
] as const;

const onPages = (role: string, minimum: 3 | 4.5, usage: string): ColorPair[] =>
  pages.map(([name, background]) => pair(`${role} on ${name}`, role, background, minimum, usage));

const textRoles = ["text.primary", "text.secondary", "text.muted"] as const;
const otherSurfaces = ["background.secondary", "surface.elevated", "surface.sunken"] as const;
const statuses = ["success", "warning", "error", "info"] as const;

export const permittedColorPairs: readonly ColorPair[] = [
  ...onPages("text.primary", 4.5, "all primary text"),
  ...onPages("text.secondary", 4.5, "supporting text"),
  ...onPages("text.muted", 4.5, "captions, placeholders"),
  ...onPages("text.link", 4.5, "links (also underlined or with a role)"),
  ...otherSurfaces.flatMap((surface) => textRoles.map((text) => pair(`${text} on ${surface}`, text, surface, 4.5, "text on a secondary surface"))),
  ...onPages("status.success.foreground", 4.5, "positive text with icon/label"),
  ...onPages("status.warning.foreground", 4.5, "warning text with icon/label"),
  ...onPages("status.error.foreground", 4.5, "error text with icon/label"),
  ...onPages("status.info.foreground", 4.5, "informational text with icon/label"),
  ...onPages("accent.assistant.foreground", 4.5, "AI action text/icon"),
  ...onPages("finance.income", 4.5, "income amounts"),
  ...onPages("finance.expense", 4.5, "expense amounts"),
  ...onPages("finance.savings", 4.5, "savings amounts"),
  ...onPages("finance.neutral", 4.5, "neutral amounts"),
  ...onPages("finance.attention", 4.5, "attention amounts"),
  ...onPages("finance.exceeded", 4.5, "exceeded-limit amounts"),
  ...onPages("border.control", 3, "input boundary"),
  ...onPages("border.focused", 3, "focus ring"),
  ...onPages("progress.fill", 3, "progress fill vs page"),
  ...onPages("progress.fillSavings", 3, "savings progress fill vs page"),
  ...onPages("progress.fillWarning", 3, "warning progress fill vs page"),
  ...onPages("progress.fillExceeded", 3, "exceeded progress fill vs page"),
  ...(["fill", "fillSavings", "fillWarning", "fillExceeded"] as const).map((fill) =>
    pair(`progress.${fill} on track`, `progress.${fill}`, "progress.track", 3, "fill distinguishable from its track"),
  ),
  pair("action.primary text", "action.primary.foreground", "action.primary.background", 4.5, "primary button label"),
  pair("action.secondary text", "action.secondary.foreground", "action.secondary.background", 4.5, "secondary button label"),
  pair("action.secondary border", "action.secondary.border", "action.secondary.background", 3, "secondary button boundary"),
  ...onPages("action.tertiary.foreground", 4.5, "text-only button label"),
  pair("action.destructive text", "action.destructive.foreground", "action.destructive.background", 4.5, "destructive confirmation label"),
  pair("action.disabled text", "action.disabled.foreground", "action.disabled.background", 3, "disabled label (WCAG exempts inactive controls; 3:1 kept for legibility)"),
  pair("text.inverse on primary action", "text.inverse", "action.primary.background", 4.5, "inverse text"),
  ...statuses.map((status) => pair(`status.${status} on surface`, `status.${status}.foreground`, `status.${status}.surface`, 4.5, `${status} banner`)),
  ...statuses.map((status) => pair(`text.primary on ${status} surface`, "text.primary", `status.${status}.surface`, 4.5, "body text inside a banner")),
  pair("accent.assistant on surface", "accent.assistant.foreground", "accent.assistant.surface", 4.5, "AI action chip"),
  pair("text.primary on assistant surface", "text.primary", "accent.assistant.surface", 4.5, "text inside an AI card"),
];

// Colour roles that are intentionally in NO pair, with the reason. A test fails if
// a role is neither paired nor listed here.
export const contrastExemptRoles: Readonly<Record<string, string>> = {
  "border.default": "decorative divider; never the only boundary of a control",
  "overlay.backdrop": "translucent scrim; nothing is read through it",
};

// Documented NON-permitted uses (kept as data so docs and tests agree).
export const forbiddenColorUses: readonly string[] = [
  "border.default (divider) as the only boundary of an interactive control: 1.2:1, decorative only",
  "progress.track as the only indicator: always pair the bar with text and an accessible value",
  "status colours as the only carrier of meaning: always add text or an icon",
  "palette.graphite[400] for text: 4.27:1 on white fails 4.5:1",
];
