# 10 Component contracts, future navigation and Home widgets

Status: **FUTURE / PROPOSED**. Nothing in this document is implemented by VF-UI-FOUNDATION-001. The components belong to **VF-UI-FOUNDATION-002**; navigation and Home belong to
later tasks ([06](06-frontend-implementation-plan.md), [03](03-navigation-architecture.md)). The contracts exist so those tasks build the same thing and so a coding agent has one
answer. Tokens: [08](08-design-tokens.md). Rules: [09](09-ui-engineering-standards.md).

Rules common to **every** component (not repeated below):

* Imports only tokens, theme, localization and `finance` presenters. No router, API client, query client or feature code (primitives receive values and callbacks).
* Takes display values, never raw backend objects; never calculates money.
* Every user-facing string arrives already translated (a prop) or is a catalog key; the component does not hold literals.
* Forwards `testID` (caller-supplied, from the registry) to its **native** target; shared components accept a `testIDScope` or `testID` and never invent a global id.
* Exposes role, label, state and value for assistive technology; target size >= 48 x 48.
* States supported where relevant: default, pressed, focused, selected, disabled, loading, success, warning, error ([08 §7](08-design-tokens.md#7-interaction-states-motion-and-sizing)).
* Never logs props; never places financial values, tokens or personal data in `testID`.

## 1. Component contracts

| Component | Purpose | Inputs (summary) | Accessibility | Localization | testID | Security / limits |
|---|---|---|---|---|---|---|
| `AppText` | Typed text from the typography roles | `role`, optional colour role, `children` | scaling on; `accessibilityRole="header"` for titles | caller passes translated text | optional pass-through | no HTML, no interpolation of untrusted markup |
| `AppIcon` | Ionicons glyph by semantic name | `name: IconName`, `active?`, size token, colour role | decorative by default (hidden); a label when it is the only content | label is a prop | none (decorative) | no remote icon names |
| `ScreenContainer` | Safe-area scroll/static page, keyboard-aware, bottom clearance | `scroll?`, `refresh?`, children | landmark; first-focus target | none | `testID` on the scroll root | clears nothing; does not read data |
| `Card` | Surface with radius 26, padding, optional elevation | `padding`, `elevation`, children | grouping only; one target if the whole card is pressable | none | optional | no nested card |
| `SectionHeader` | Section title with optional action | `title`, `action?` | `accessibilityRole="header"` | translated strings | action id | none |
| `Divider` | Decorative separator | none | hidden from assistive technology | none | none | never the only control boundary (1.22:1) |
| `Button` | Primary, secondary, tertiary, destructive actions; colours from `buttonColors`, label style from `buttonTextStyle` | `variant`, `label`, `onPress`, `loading`, `disabled` | role button; busy state; disabled reason in text | label prop | required for any action | ignores presses while `loading`; destructive is never default in a dialog |
| `IconButton` | Icon-only action | `icon`, `accessibilityLabel` (required), `onPress` | label required; 48 x 48 | label prop | required | as Button |
| `TextField` | Single/multi-line text input | `label`, `value`, `onChangeText`, `error?`, `helper?` | label linked; error announced; focus order | translated label/error | `testID` on the native input | `secureTextEntry` option; never logs value |
| `AmountField` | Decimal input kept as a **string** | `value: string`, `currency`, `onChangeText`, `locale` | decimal keypad; announces currency | accepts `,` or `.`, **normalises to `.` before validation**, keeps digits as typed | on the input | never `Number()`; no rounding; currency is displayed, not chosen by language |
| `SelectField` | Pick one option (sheet) | options with stable `key`, `value`, `onChange` | role button + selected state; focus returns to opener | translated labels | field and each option id (instance key for data-driven options) | option keys are not raw ids in the id |
| `MoneyText` | Show a money value | a `MoneyPresentation` from `presentMoney` | spoken `accessibilityText`; hidden mode speaks "Amount hidden" | via presenter | optional | never receives a hidden amount's digits when hidden |
| `StatusBadge` | Short status | `tone`, `label`, `icon?` | text or icon always present | translated label | optional | colour never the only cue |
| `ProgressBar` | Progress | a `ProgressPresentation` (render `statusLabel` when present) | `accessibilityRole="progressbar"` with text value; exceeded state shown and spoken | via presenter | optional | clamps only the paint |
| `FinancialWidget` | Home widget frame ([§3](#3-future-home-widgets)) | title, value (`MoneyPresentation`), target, progress, secondary values, three actions | actions are separate targets; title is a header | translated props | `vf.home.widget.<category>.details|ai|more` | an action opens the entity's own route/conversation; no financial data leaves the device because a widget is opened |
| `LoadingState` / `EmptyState` / `ErrorState` | Screen or section states | `what`, `onRetry` | polite live region; Retry labelled with what failed | translated | scope-expanded `.loading` `.empty` `.error` `.retry` | error text from the user-facing mapper only |
| `SuccessMessage` | Non-blocking confirmation | `message`, auto-dismiss | announced politely | translated | optional | no sensitive values in the text |
| `BottomSheet` | Transient task or picker | `title`, `onDismiss`, children | focus moves in and returns to the opener; swipe and a Close button | translated | sheet and close ids | dirty content asks before dismissal |
| `ConfirmDialog` | Destructive or discard confirmation | `title`, `message` (names the object and consequence), `confirmLabel`, `cancelLabel` | focus on the safe action first | translated | `vf.overlay.confirm.accept` / `.cancel` | destructive confirm is never the default |

Reuse guidelines: extend an existing component with a typed variant instead of cloning; keep exceptions local and state why; two screens needing the same interaction is the trigger to extract.
The existing `QueryBoundary`, `InlineError`, `PagedListFooter` and `AccountPicker` stay and are adopted incrementally. `QueryBoundary` and `InlineError` accept an opt-in `testIDScope` and `AccountPicker` an opt-in `testIDPrefix`; **`PagedListFooter` has no test id input yet** (its two buttons are in the legacy baseline).

## 2. Future navigation standards (proposed; no navigation was changed)

Direction from the project owner, consistent with [03](03-navigation-architecture.md): a **floating bottom navigation** with five destinations, a **Home header** with Profile, AI chat and a hidden side panel.

| Topic | Standard |
|---|---|
| Destinations | Home, Activity, Accounts, Planning, Insights; Add is a separate action, not a sixth destination |
| Floating bar | 64 high, 16 side margin, 12 above the bottom safe-area inset, radius 26, `elevation.floating`; sits above the keyboard and hides while the keyboard is open |
| Active / inactive | active: filled icon, `text.primary`, visible label; inactive: outline icon, `text.muted`; the state is shape and weight as well as colour |
| Icon and label | icon 24 over a label of `caption` role, centred; the label is always visible (no icon-only tabs); at large text the bar grows, labels wrap to two lines |
| Targets | each tab >= 48 x 48 with 8 between; the bar never overlaps the last list item (`bottomNavigationClearance` plus the bar height is added to scroll content padding) |
| Keyboard | the bar is hidden or moves above the keyboard; forms never sit under it |
| Details | pushed detail screens hide the bar ([03 decision D-01](06-frontend-implementation-plan.md#3-decisions-requiring-owner-approval)); back returns to the originating tab and scroll offset |
| Modal | create and edit forms are modals; Quick add is a sheet; unsaved changes are confirmed |
| Deep links | the only external link is the auth callback; app-route links resolve only when signed in, otherwise to sign-in; unknown routes show "Go to start" |
| Authentication boundary | the bar and every protected route exist only inside the signed-in group; signing out unmounts them and clears user state |
| Route accessibility | each tab has role `tab`, a selected state and the translated name; the screen title is a header |
| Stable ids | `vf.navigation.home|activity|accounts|planning|insights|add` (already **reserved**) |
| Home header | Profile (left), AI chat and Menu (right); the hidden side panel holds account and application information (profile, settings, categories, log out) and opens from the Menu button and an edge swipe that must not conflict with the iOS back gesture (**UNVERIFIED**; device check). Ids reserved: `vf.home.profile`, `vf.home.ai`, `vf.home.menu` |

Library constraint: Expo Router 58 ships `Tabs`; `expo-router/unstable-native-tabs` is unstable and a floating, custom-styled bar needs a custom `tabBar`. Whether a floating bar can be built on `Tabs` with a custom `tabBar` without losing tab-state preservation is a **spike for the navigation task**, not a fact.

## 3. Future Home widgets

The user chooses which financial information matters most. The first Home supports **two primary configurable widgets** out of three categories.

| Category | Meaning | Dominant value | Target / comparison | Progress | Secondary values |
|---|---|---|---|---|---|
| Available money | money the user can use; wording follows C3 (a per-account "available to reserve", **never** "total balance" or "safe to spend") | one account's `reservable_amount` | its balance | optional | reserved, balance |
| Savings goals | progress toward goals | saved amount of the selected goal | target amount | percentage from the backend | remaining, due date |
| Spending and budgets | a budget's period | spent | limit | percentage from the backend | remaining, exceeded state |

Each widget contains: a category title (a header), **one dominant financial value** (`displayAmount` or `largeAmount` role, `MoneyPresentation`), a target or comparison where it applies, a percentage progress bar only where meaningful, supporting values, and three actions:

* **Details** opens the entity's own screen. **AI** opens a conversation scoped to the selected widget and category (the id of the entity is passed to the conversation; the conversation history is separated by authenticated user and authorized resource). **More** opens a menu (hide widget, change which entity it shows). Removing a widget changes preferences only.
* Visual method: white card, radius 26, `financialCardPadding`, no nested card; value in the largest role; progress bar 8 high with the value also printed; actions as 48 x 48 icon buttons with labels; the AI action uses the `accent.assistant` colour; ids `vf.home.widget.<category>.details|ai|more` (**reserved**).
* Constraints: no value is combined across accounts or currencies (Q10, C3); a widget bound to one account shows that account's currency; a missing value shows `—`, never `0`; opening a widget sends nothing to an AI service; configuration lives on the device or in an owner-approved preference API (**undecided**, UI-D7).
* Not implemented: the AI action, the AI backend, widget configuration storage and the final Home screen.
