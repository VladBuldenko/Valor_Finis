// Radii and border widths. 26 (financial card) and 13 (control) are approved
// values from the first Graphite palette; the rest are derived roles.
export const radius = {
  none: 0,
  small: 8,
  control: 13,
  medium: 16,
  large: 20,
  card: 26,
  circle: 9999,
} as const;

export const shapeRoles = {
  input: radius.control,
  button: radius.control,
  card: radius.card,
  floatingNavigation: radius.card,
  bottomSheetTop: radius.card,
  iconButton: radius.circle,
  badge: radius.circle,
  progressBar: radius.circle,
} as const;

export const borderWidth = {
  none: 0,
  default: 1,
  focus: 2,
} as const;
