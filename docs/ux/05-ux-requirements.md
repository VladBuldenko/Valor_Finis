# VF-UX-ARCHITECTURE-001 — 05 UX requirements

Product-specific requirements for the redesign. They are **requirements for a later implementation**, not a visual style: no colour palette, brand or
illustration is defined here. They sit on top of the binding copy rules C1–C8 in `docs/mvp/mvp-decision-record.md`, which this file never relaxes.

## 1. Official references used

These were opened at the baseline date and respond (HTTP 200). They are guidance, not requirements of this repository; where a rule below is
numeric it is the product's own choice and says which guideline it follows.

| Area | Reference |
|---|---|
| iOS tab bars, navigation, sheets, alerts, layout, typography, accessibility | [Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) · [Navigation and search](https://developer.apple.com/design/human-interface-guidelines/navigation-and-search) · [Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets) · [Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts) · [Layout](https://developer.apple.com/design/human-interface-guidelines/layout) · [Typography](https://developer.apple.com/design/human-interface-guidelines/typography) · [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) |
| Android / Material 3 | [Navigation bar](https://m3.material.io/components/navigation-bar/guidelines) · [Structure](https://m3.material.io/foundations/designing/structure) · [Accessible design](https://m3.material.io/foundations/accessible-design/overview) · [Predictive back](https://developer.android.com/guide/navigation/custom-back/predictive-back-gesture) · [Android accessibility principles](https://developer.android.com/guide/topics/ui/accessibility/principles) |
| Web/mobile accessibility standard | [WCAG 2.2](https://www.w3.org/TR/WCAG22/) (1.4.3 contrast, 1.4.4 resize text, 1.4.11 non-text contrast, 2.5.8 target size) · [Understanding 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) |
| React Native / Expo | [React Native accessibility](https://reactnative.dev/docs/accessibility) · [Expo Router docs](https://docs.expo.dev/router/introduction/) |
| Store policy affecting Settings | [Offering account deletion in your app](https://developer.apple.com/support/offering-account-deletion-in-your-app/) |

The design must not imitate any existing finance application's layout, colour or iconography.

## 2. Visual hierarchy and typography

**Hierarchy rule:** each screen has one answer to "what do I need first". Order of emphasis: (1) the number or status the user came for, (2) the one primary
action, (3) supporting rows, (4) secondary and explanatory text.

| Level | Use | Size/weight (scalable) | Notes |
|---|---|---|---|
| Large title | tab screens | 34 / bold (iOS large title; Android top app bar title) | one per tab screen, from the navigation header only (no in-body duplicate) |
| Display amount | Home account balance, goal remaining | 28 / bold, tabular figures | `fontVariant: ["tabular-nums"]` |
| Title | section headers inside a screen | 20 / semibold | `accessibilityRole="header"` |
| Headline | row primary text | 17 / semibold | |
| Body | default | 16–17 / regular | |
| Secondary | dates, helper, counts | 14 / regular, secondary colour | |
| Caption | badges, fine print | 12 / regular | never below 12; never the only carrier of meaning |

Rules: system fonts (San Francisco / Roboto) so Dynamic Type and the Android font scale apply; all text scales (no `allowFontScaling={false}` except the tab
bar label and badges, capped at `maxFontSizeMultiplier={1.3}`); at most three weights; sentence case everywhere; one section = one header + one card; spacing on
a 4-pt grid (8 within a row, 16 between rows, 24 between sections); card surfaces use elevation or a hairline, never both.

## 3. Buttons and actions

| Kind | Look | Rule |
|---|---|---|
| Primary | filled | **at most one per screen**; the action the screen exists for (Save, Add, Confirm) |
| Secondary | outlined or tonal | alternative action of the same weight class (Cancel on a modal is a header text button, not secondary) |
| Tertiary | text | navigation-like actions inside content ("See all accounts") |
| Destructive | red text in rows; red filled only in the confirmation dialog | never the default button of a dialog |
| Row | whole row is the target, with a chevron when it navigates | **no outlined "Open" or "Edit" button per row** |

Per-item actions (Goal: Manage funds, Edit, Delete; Account: Edit, Archive, Delete) move into the detail screen or a row overflow sheet. A card never shows
more than one visible action button. Primary actions of forms sit in a sticky footer in the lower third of the screen (one-handed reach); the header holds only
Cancel. Disabled buttons are avoided: show the validation reason instead (§5).

## 4. Monetary values and dates

**Money**
* Amounts are decimal strings from the backend. The app formats **text only**: it never parses to a binary float, never rounds, never sums or compares (CLAUDE.md,
  decision C3). The current helper `formatAmount` returns `"1200.00 EUR"`; the target adds digit grouping per locale by string manipulation and keeps the code.
* Format: grouped digits, the backend's two decimals, a thin gap, then the ISO currency code: `1,200.00 EUR`. A symbol is never used because the app is multi-currency
  and `$` is ambiguous.
* Sign: a true minus (`−`) for negative values and the words "shortfall"/"over budget" where meaning matters; **colour is never the only signal** (WCAG 1.4.1).
* Tabular figures, right-aligned in lists so digits line up.
* Never show a figure without its currency. Never place amounts of different currencies in one sentence, row or total. Groups are headed by currency.
* "—" or "Not available" for a value the backend returned as `null`; **never `0.00`** for unknown (as the Financial plan screen already does).
* Test data for the formatter: `0.00`, `-0.01`, `1234567.89`, `0.10`, `1e3` rejected, very long values, RTL locale.

**Dates**
* Backend dates are `YYYY-MM-DD` calendar dates and are formatted **without constructing a local `Date` from the string** (that shifts the day across time zones). The
  existing `monthLabel` in `planning-view.ts` is the pattern.
* Display: `28 Dec 2026` (locale order), month headers `December 2026`. Relative words ("Today", "Yesterday") only where the server date is stated beside them (decision Q8,
  rule C4): a surface that depends on "today" shows "As of 28 Dec 2026".
* Date entry uses a native picker or a validated `YYYY-MM-DD` field with the format shown; the future/past limits come from the backend error, not from the device clock.

## 5. Accessibility, input and forms

| Topic | Requirement |
|---|---|
| Touch targets | minimum **44×44 pt** (iOS), **48×48 dp** (Android); product rule: 48×48 everywhere and ≥ 8 pt between targets. WCAG 2.5.8 (24 px) is a floor, not the goal. `hitSlop` may extend an icon to the minimum, never beyond a neighbour. |
| Screen reader | every control has `accessibilityRole` and a label that includes its value ("Groceries, 45.00 EUR, 12 December, expense"); a card that is one tap target is one accessible element with a composed label; headers use `accessibilityRole="header"`; decorative icons are hidden; loading indicators carry a label (`loadingA11y` exists); success and failure are announced with `AccessibilityInfo.announceForAccessibility` or a polite live region. |
| Large text | no fixed heights on text containers; rows wrap and grow; buttons grow; tested at the largest accessibility size on iOS and 200 % font scale on Android; horizontal clipping is a defect. |
| Contrast | text 4.5 : 1 (3 : 1 for ≥ 24 px or 19 px bold); borders, icons and focus/selection states 3 : 1 (WCAG 1.4.3 and 1.4.11). Verified with a tool in F2 for every token pair. |
| Dark mode | `app.json` says `userInterfaceStyle: "automatic"` but no screen reads the colour scheme, so dark-mode rendering is unverified. **Decision D-07**: ship light only (`"light"`) or implement colour tokens for both. |
| Keyboard | `keyboardShouldPersistTaps="handled"` on every form scroller (enforced by `keyboard-tap-forms.test.ts`); `keyboardDismissMode="on-drag"`; the focused field is scrolled above the keyboard; amount fields use the decimal keypad and accept `,` or `.` as the separator, normalising to `.` before validation; the return key moves to the next field and submits only on the last single-line field; multi-line fields never submit. |
| Safe areas | use `react-native-safe-area-context` insets (installed) instead of the deprecated React Native `SafeAreaView` (the only warning seen in local acceptance); sticky footers add the bottom inset; the Quick add button respects the tab bar. |
| One-handed use | primary actions and the "+" button in the lower half; no critical action reachable only in the top corners; pull-to-refresh on every list (exists). |
| Validation | validate on blur and on submit; show the message under the field in text (not only a native `Alert`) and move focus to the first invalid field; do not disable Submit for invalid input; map backend `code` values to field or form messages; keep typed input after any failure. |
| Destructive actions | every delete asks a native confirmation that names the object and the consequence ("Delete this expense? Main Checking returns to 1,500.00 EUR."); the destructive button is not the default; archive is offered before delete where the backend supports it; **no confirmation for Log out**; "Discard changes?" for dirty forms ([03 §12](03-navigation-architecture.md#12-unsaved-form-protection)). |
| Duplicate submission | a submit control shows progress and ignores repeated taps for the life of the request (existing create-attempt guards and `client_request_id`); a retry after a lost response reuses the same attempt (existing). |

## 5.1 Loading, empty, error and retry states

| State | Requirement |
|---|---|
| Loading (first) | skeleton rows or a labelled spinner per **section**, never a blank screen; the header and Quick add remain usable. |
| Refreshing | pull-to-refresh with the old data still visible; a failed refresh keeps the data and shows an inline error with Retry (`InlineError`, exists). |
| Empty | one sentence of what is missing, one primary action ("Add your first expense"); empty is never shown when the load failed. |
| Error | plain language, no HTTP codes or exception text; **Retry** on every load failure (exists, MF-3); partial failure of one Home section must not hide the others. |
| Offline | the same error state with the cause named ("No connection"); cached data is shown when present; cues beyond Retry are P1 (M12). |
| Success | a non-blocking confirmation after create/update/delete ("Expense added", with Undo only where the backend supports it); announced to screen readers; the changed row is visible in the list when the user returns. |

## 6. Terminology

One word per concept on every screen, button, accessibility label and document aimed at users.

| Concept | Use | Do not use | Basis |
|---|---|---|---|
| Money in an Account | Balance | Total balance, cash | C3 |
| Reservable amount | Available to reserve | Available funds, safe to spend | C3 |
| Money earmarked for a Goal inside an Account | Reserved for goals | Allocated, locked, moved | C2 |
| Goal money not tied to an Account | Saved outside accounts (proposal; today "Tracked") | Tracked | D-05 |
| Giving a reservation back | Release back to {Account} | Withdraw | C2; current button already says "Release reservation" |
| Rule proposal | Suggestion | Proposal, execution | existing |
| Preview | Example | Simulation, forecast | C8 |
| Upcoming bill | Bill | Obligation, future obligation | users' vocabulary |
| Link between an expense and a bill date | Linked expense | Reconciliation, match | a link is the user's statement, not a bank match (002C2 contract) |
| Integrated plan | Financial plan | Integrated planning, goals/planning | internal name |
| Income − Expenses | Net (Income − Expenses) | Cash flow, profit | not bank-reconciled |
| Server date | "As of {date}" | "Today" without a date | Q8, C4 |

## 7. Known problems and recommendations

| # | Problem (evidence) | Recommendation | Acceptance |
|---|---|---|---|
| 1 | Technical route names as titles: `goals/planning`, `expenses/[id]`, `receipts/upload`, `receipts/[id]` have no registered title ([02 §7.4](02-screen-inventory.md#74-technical-or-inconsistent-titles)). | Register a user-facing title for every route in the `(app)` layout ("Financial plan", "Expense", "Scan receipt", "Review receipt"); add the route-manifest test ([03 §14](03-navigation-architecture.md#14-compatibility-tests-documents-links)); remove in-body duplicates of header titles (23 screens). | No route renders its path or `[id]` as a title; manifest test passes; manual pass over all 47 screens. |
| 2 | Excessively long explanatory paragraphs (Savings plans, Financial plan, Goal plan, Bills). | Progressive disclosure: one visible sentence (≤ 2 lines at default size) plus a collapsed "How this works" row. **Binding copy stays visible where a decision rule requires it** (C1 AUTO wording, C2 reservation semantics, the safety-floor warning, consent text, the unlinked-bills limitation that explains a possible double count). | Each screen shows ≤ 2 sentences of explanation before the first interactive element; every binding string is still reachable without scrolling past a collapsed section. |
| 3 | Too many equally prominent outlined buttons (Dashboard 11, Goals 11 button-styled controls). | Button hierarchy (§3); navigation by tabs and rows; per-item actions in detail or overflow. | ≤ 1 primary and ≤ 2 secondary visible actions per screen; no screen has more than 4 button-styled controls. |
| 4 | Weak visual hierarchy: same card style for every section, same weight everywhere. | Type scale (§2), Home hierarchy ([01 §4](01-information-architecture.md#4-capability-register-every-existing-mvp-capability-has-a-destination) and Home spec below), section headers, spacing grid. | Review against the hierarchy rule on 5 hub screens with the owner. |
| 5 | Tracked contributions confuse users ("Tracked (not tied to an account)", "Where to record it"). | Show the Goal's saved amount as two labelled parts using backend fields: "Saved outside accounts" and "Reserved in accounts". Replace the two radio groups with one question: **"Where is this money?"** → "Outside accounts" / "In an account". Explain each in one line. (Wording is **D-05**; reservation semantics stay C2.) | Moderated device test: 5 people can say what each choice does without help. |
| 6 | Reservation and withdrawal wording ("Withdraw" for both tracked withdrawal and reservation release). | Reserve: "Set aside from {Account}". Release: "Release back to {Account}" with the fixed line "Your account balance does not change." Tracked removal: "Remove saved amount". Never "transfer", "deposit", "pay". | Copy matches C2; no screen uses "Withdraw" for a release. |
| 7 | Upcoming bills nested inside Goals. | Planning › Bills (`/bills`), Home "Upcoming payments", bills card removed from Goals ([01 §3](01-information-architecture.md#3-evaluation-of-the-proposed-structure-against-the-code)). | `/goals` contains no bills UI; bills reachable from Home and Planning. |
| 8 | Long monthly forecast list (12 expanded months on the Financial plan screen). | Lead with a three-line summary: the next full month's remainder or shortfall, the first month with a shortfall (chosen by scanning the backend's `remainder_direction`, not by computing), and the nearest bill. Show the next 3 months as cards and the other 9 behind "All 12 months". Values stay the backend's. | The decision-relevant number is visible without scrolling; no money is calculated on the device. |
| 9 | Important actions need excessive scrolling (Add expense is at the top of a list, Log out at the bottom of the Dashboard, Goals actions per card). | Global "+" (Quick add), sticky primary footers in forms, Settings for Log out, per-item actions in detail. | Add expense reachable in ≤ 2 taps from Home, Activity and Accounts; no primary action below a long list. |

### Home specification (referenced above)

Visible on first paint on a 6.1″ phone (no scrolling): header (title, Inbox bell, Settings), **Accounts** card (up to 3 rows, "See all"), **This month** card
(Income, Expenses, Net with the period note), the "+" button. After one scroll: **Upcoming payments** (next 3), **Budgets** (3 most at risk), **Goals** (top 2 by priority), **Recent
activity** (5). Drill-down: every card header and "See all" goes to its screen; rows go to detail.

| Section | Source (existing API) | Rule |
|---|---|---|
| Accounts | `GET /accounts` | Row = name, balance, "Reserved {x}" and "Available to reserve {y}" in that Account's currency; group by currency; **no total** (Q10); archived Accounts hidden |
| This month | `GET /analytics/financial-overview` (base currency, incomplete-data notice) | Backend figures only; "Net (Income − Expenses)" |
| Upcoming payments | `GET /future-obligations/upcoming` | per-currency amounts, no sum across currencies; link rows to the bill |
| Budgets | `GET /analytics/budget-status` | risk wording from the backend status; progress bar plus text |
| Goals | `GET /analytics/goal-progress` + `GET /goals` | priority order, progress, remaining; link "Financial plan" |
| Recent activity | first page of `GET /expenses` and `GET /income` | merged by their own dates in the view, type labelled, Transfers not included and the card says "Expenses and income" (D-04) |

**New user (no data):** one welcome card replaces the sections: "Add your first account" (primary) and two secondary suggestions (add income, add an expense). Each section appears
only when its data exists or its own empty state is useful. **Partial error:** each section loads independently with its own skeleton, error and Retry; one failure never blanks the Home. **Multi-currency:**
Accounts, Upcoming and Budgets are grouped by currency; This month uses the backend's base currency and its incomplete-data notice; nothing is converted or summed across currencies.
