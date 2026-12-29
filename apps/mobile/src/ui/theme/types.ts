// Structurally compatible with React Native's TextStyle, without importing it, so
// the theme stays testable under plain Node.
export type TextStyleSpec = {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontWeight: "400" | "500" | "600" | "700";
  readonly letterSpacing: number;
  readonly color: string;
  readonly fontVariant?: "tabular-nums"[];
};

export type WindowSizeClass = "compact" | "medium" | "expanded";
