// LEVEL 2 - semantic colour roles. This is what screens and components import.
// Each leaf references a primitive from tokens/colors.ts (or derives an rgba from
// one), so a global colour decision changes in exactly one place.
import { palette, withAlpha } from "../tokens/colors.ts";
import { opacity } from "../tokens/opacity.ts";

const g = palette.graphite;

export const semanticColors = {
  background: { primary: g[50], secondary: palette.white },
  surface: { default: palette.white, elevated: palette.white, sunken: g[50] },
  text: {
    primary: g[900],
    secondary: g[700],
    muted: g[600],
    inverse: palette.white,
    link: g[900],
  },
  border: {
    default: g[100], // decorative divider only
    control: g[400], // necessary control boundary, >= 3:1
    focused: g[900],
  },
  action: {
    primary: { background: g[900], foreground: palette.white },
    secondary: { background: palette.white, foreground: g[900], border: g[400] },
    // Text-only action: no fill and no border, drawn on the page or a card.
    tertiary: { foreground: g[900] },
    destructive: { background: palette.red[700], foreground: palette.white },
    disabled: { background: g[100], foreground: g[400] },
  },
  status: {
    success: { foreground: palette.green[700], surface: palette.green[50] },
    warning: { foreground: palette.amber[700], surface: palette.amber[50] },
    error: { foreground: palette.red[700], surface: palette.red[50] },
    info: { foreground: palette.blue[700], surface: palette.blue[50] },
  },
  // Finance colours carry MEANING, not sign. An expense is neutral by default;
  // red is reserved for errors, destructive actions and exceeded limits.
  finance: {
    income: palette.green[700],
    expense: g[900],
    savings: palette.green[700],
    neutral: g[700],
    attention: palette.amber[700],
    exceeded: palette.red[700],
  },
  progress: {
    track: g[100],
    fill: g[900],
    fillSavings: palette.green[700],
    fillWarning: palette.amber[700],
    fillExceeded: palette.red[700],
  },
  accent: {
    assistant: { foreground: palette.violet[700], surface: palette.violet[50] },
  },
  overlay: { backdrop: withAlpha(g[900], opacity.backdrop) },
} as const;

export type SemanticColors = typeof semanticColors;
