// Icon conventions. One family only: Ionicons from @expo/vector-icons, which is
// already a dependency and renders the same glyphs on iOS and Android. SF Symbols
// (expo-symbols) are iOS-only and are NOT mixed in. Every semantic icon maps to
// an [inactive, active] pair: outline when inactive, filled when selected. Names
// are checked against the installed glyph map by a unit test, so a rename in a
// library upgrade fails CI instead of rendering a blank square.
//
// This file is data only. The AppIcon component (size, colour, accessibility,
// touch area) is VF-UI-FOUNDATION-002.
export const iconFamily = "Ionicons" as const;

type IconPair = readonly [inactive: string, active: string];

const pair = (outline: string, filled: string): IconPair => [outline, filled];
const same = (name: string): IconPair => [name, name];

export const icons = {
  // Primary navigation
  home: pair("home-outline", "home"),
  activity: pair("swap-vertical-outline", "swap-vertical"),
  accounts: pair("wallet-outline", "wallet"),
  planning: pair("flag-outline", "flag"),
  insights: pair("stats-chart-outline", "stats-chart"),
  add: same("add"),
  // Header
  profile: pair("person-circle-outline", "person-circle"),
  assistant: pair("sparkles-outline", "sparkles"),
  menu: same("menu-outline"),
  settings: pair("settings-outline", "settings"),
  notifications: pair("notifications-outline", "notifications"),
  // Row and card actions
  details: same("chevron-forward"),
  more: same("ellipsis-horizontal"),
  edit: same("create-outline"),
  delete: same("trash-outline"),
  close: same("close"),
  back: same("chevron-back"),
  search: same("search-outline"),
  filter: same("filter-outline"),
  calendar: pair("calendar-outline", "calendar"),
  receipt: pair("receipt-outline", "receipt"),
  visibilityOn: same("eye-outline"),
  visibilityOff: same("eye-off-outline"),
} as const;

export type IconName = keyof typeof icons;

// Icons are meaningful only with a text alternative. Decorative icons next to a
// visible label are hidden from the screen reader; icon-only buttons carry a
// localized accessibilityLabel and a 48 x 48 target.
export const iconRules = {
  decorativeWhenLabelled: true,
  iconOnlyRequiresLabel: true,
  strokeWeight: "outline-inactive-filled-active",
} as const;
