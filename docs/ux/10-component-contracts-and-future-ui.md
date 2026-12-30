# 10 Component contracts, future navigation and Home widgets

Status: **§1 IMPLEMENTED** by VF-UI-FOUNDATION-002 in `apps/mobile/src/ui/components` (rendered tests with a mocked native layer; checked by eye in the iOS Simulator
through the [development gallery](#12-development-gallery); **not** verified on a physical device or on Android). §2 and §3 stay **FUTURE / PROPOSED**. Tokens: [08](08-design-tokens.md).
Rules: [09](09-ui-engineering-standards.md).

Rules common to **every** component (not repeated below):

* Imports only tokens, theme, localization and `finance` presenters. No router, API client, query client or feature code (primitives receive values and callbacks).
* Takes display values, never raw backend objects; never calculates money.
* Every user-facing string arrives already translated (a prop) or is a catalog key; the component does not hold literals.
* Forwards `testID` (caller-supplied, from the registry) to its **native** target; shared components accept a `testIDScope` or `testID` and never invent a global id.
* Exposes role, label, state and value for assistive technology; target size >= 48 x 48.
* States supported where relevant: default, pressed, focused, selected, disabled, loading, success, warning, error ([08 §7](08-design-tokens.md#7-interaction-states-motion-and-sizing)).
* Never logs props; never places financial values, tokens or personal data in `testID`.

## 1. Component contracts

Import from `src/ui/components` (React Native). `src/ui` (the older entry) stays free of React and is unchanged for its users. `GraphiteProvider { language, region, hideAmounts }`
supplies the translator, the number and date format and privacy mode; without it the defaults are English with amounts visible.

| Component | Purpose | Inputs (summary) | Accessibility | testID | Limits |
|---|---|---|---|---|---|
| `AppText` | Typed text | `variant`, `color`, `action`, `align`, `isAmount`, `style` (layout only) | scaling on; titles are headers | pass-through | amounts stay on one line and shrink; they are never cut off or split |
| `AppIcon` | Glyph by meaning | `name: IconName`, `size`, `color`, `active`, `accessibilityLabel` | hidden unless labelled | pass-through | names come from `tokens/icons.ts`; icons do not grow with the text size |
| `ScreenContainer` | Safe area, scroll, keyboard | `scroll`, `edges`, `refreshing`, `onRefresh`, `floatingNavigation`, `testID`, `testIDScope` | none | scope `.refresh` | virtualised lists use `scroll={false}`; a tall multiline field keeps the caret above the keyboard, not always its whole frame |
| `Card` | Surface, radius 26 | `variant` elevated/outlined/flat, `padding`, optional `onPress` + required `accessibilityLabel` | a button only when pressable | pass-through | no nested cards |
| `SectionHeader` | Title, description, action | `title`, `description`, `icon`, `action` | header | the action's own | |
| `Divider` | Decoration | none | hidden | none | |
| `Button` | primary, secondary (outlined), tertiary (ghost), destructive | `label`, `onPress`, `variant`, `loading`, `disabled`, `leftIcon`, `rightIcon`, `fullWidth`, `compact` | role button; busy and disabled states | `testID` | ignores presses while loading; no global debounce |
| `IconButton` | Icon-only action | `icon`, `accessibilityLabel`, `variant` neutral/primary/subtle/destructive, `unreadCount` | 48 x 48; the count is spoken | `testID` | |
| `TextField` | Text input | `label`, `value`, `onChangeText`, `helper`, `error`, `required`, `disabled`, `readOnly`, `multiline`, `trailing` and the usual keyboard props | label and required state spoken; error announced | `testID` on the input | never logs or rewrites what is typed; **privacy mode does not mask typed input** |
| `AmountField` | Decimal input kept as a **string** | `value`, `onChangeText`, `currency`, `error`, ... | names the currency | `testID` input **and** `testIDScope` `.clear`, both required | passes text through unchanged; explains `1,000.50` as ambiguous; the screen's validator decides what is accepted |
| `SelectField` | Pick one option in a sheet | `options` with stable `key`, `value`, `onChange`, `loading`, `error`, `placeholder` | selected state; focus returns | scope (required); options use `optionTestId` with a session key | the list is not virtualised; see [§1.3](#13-behaviour-contracts) for changes while it is open |
| `MoneyText` | Show money | `money` from `presentMoney`, `size`, `tone`, `align` | spoken text; hidden mode says "Amount hidden" | pass-through | hides digits and tone in privacy mode even if the presentation was not built hidden |
| `StatusBadge` | Short status | `tone`, `label`, `icon` | icon and text, never colour alone | pass-through | not privacy-aware: a status about an amount is left out by its owner |
| `ProgressBar` | Progress | `progress` from `presentProgress`, `label`, `hiddenLabel`, `variant` | progressbar with a text value; `label` is its name, never its value | pass-through | while amounts are hidden only `hiddenLabel`, or a neutral word, is spoken; only the paint is clamped; 125% reads 125% |
| `FinancialWidget` | Home widget frame | `title`, `subtitle`, `icon`, `state` ready/loading/error/empty, `view` (`goalWidgetView` / `spendingWidgetView`), `onOpenDetails`, `onOpenAssistant`, `onOpenMore`, `onRetry`, `detailsRef`, `assistantRef`, `moreRef`, `note` | three separate named actions | scope (required) `.details` `.assistant` `.more` | shows backend strings; computes nothing; an action without a handler is disabled |
| `LoadingState` / `EmptyState` / `ErrorState` | Screen or section states | translated strings; `onRetry`, `retrying`, actions | busy or live region | `testIDScope`, required with a button | `ErrorState` accepts strings only, never an error object |
| `SuccessMessage` | Confirmation | `message`, `visible`, `onDismiss`, `duration` | announced | `testID` | show only after confirmed success |
| `BottomSheet` | Transient task or picker | `visible`, `title`, `onClose`, `dismissOnBackdrop`, `returnFocusRef` | focus to the title and back; escape gesture | scope (required) `.sheet` `.close` `.backdrop` | React Native `Modal`: **no swipe-to-dismiss, no detents**; unsaved input is the caller's concern |
| `ConfirmDialog` | Confirm or destroy | `visible`, `title`, `description`, `confirmLabel`, `onConfirm`, `onCancel`, `destructive`, `loading`, `operationKey` | focus on Cancel; busy state on both buttons; backdrop inert | scope (required) `.confirm` `.cancel` | confirms once; [§1.3](#13-behaviour-contracts) says when again |

Reuse guidelines: extend an existing component with a typed variant instead of cloning; keep exceptions local and state why; two screens needing the same interaction is the trigger to extract.
The existing `QueryBoundary`, `InlineError`, `PagedListFooter` and `AccountPicker` stay and are adopted incrementally. `QueryBoundary` and `InlineError` accept an opt-in `testIDScope` and `AccountPicker` an opt-in `testIDPrefix`; **`PagedListFooter` has no test id input yet** (its two buttons are in the legacy baseline).

### 1.1 Product adoption so far

Only the Add Expense form: its title field uses `TextField` and its submit button uses `Button`. Behaviour, payload and identifiers are unchanged
(`expense-form-integration.test.ts`). The rest of that form keeps its old styling until it is migrated as a whole.

### 1.2 Development gallery

`apps/mobile/gallery` is a separate Expo project root that shows every component with synthetic data. It has no router, account, API or storage, and the product imports nothing
from it (`src/ui/gallery.test.ts`). Its identifiers (`vf.gallery.*`) live in the central registry, so those **strings** are present in a production bundle; its screens, words and demo data are not.

From `apps/mobile`: `npm run ui:gallery`, then open the printed `exp://` address in Expo Go on the same network. On a physical iPhone, Expo Go needs the same Expo account as the Expo CLI
(`npx expo login`). Stop with Ctrl+C. It is not part of any EAS build.

`gallery/widget-demo.ts` holds the whole state of a demo widget (kind, state per kind, period, hidden, open sheet, running retry). The widget, its sheets and the selectors above it only read it, so
changing the widget from its menu also changes the selectors. Retry goes Error → Loading → Ready locally; a state chosen by hand, a change of widget, a reset or leaving the section cancels it.
`gallery/testing/driver.ts` lets tests operate the gallery; its entry never imports that file.

### 1.3 Behaviour contracts

**`SelectField`.** A choice is reported once and only for an option that is on offer at that moment. Becoming `disabled` closes the list, keeps the value and does not reopen it when enabled again.
`loading` keeps the list open but offers nothing. A tap on an option that was removed, a second tap, or a tap while the list slides away is ignored. No option is ever chosen for the user;
if the chosen one disappears, the placeholder is shown and `onChange` is not called.

**`ConfirmDialog`.** One confirm locks the operation, so it cannot be sent twice. What `onConfirm` returns decides when it can be confirmed again:

| `onConfirm` returns | The button works again | Meanwhile |
|---|---|---|
| a promise (**preferred**) | only when it settles, successfully or not | busy: Confirm shows a spinner and reports `busy`; Cancel, Android Back and the escape gesture do nothing |
| `false`, or throws | at once: nothing was started | |
| anything else | after closing, or when `loading` goes back to false | the dialog cannot know more; Cancel works unless `loading` is set |

* **`loading` and a promise.** Busy means either of them. `loading` ending first does not unlock a running promise, and the other way round.
* **Closing.** The user cannot close a running operation, because that would look like a cancellation and stop nothing. The owner still can (`visible = false`), for example on
  navigation or its own timeout; that does not cancel the request either. A dialog whose promise never settles stays busy, so give the request a timeout. If a real cancellation exists, the
  owner offers it itself.
* **Reopening.** While the promise is pending, the same operation opens busy and cannot be sent again; if it ended meanwhile, it can be confirmed.
* **Another operation.** When one mounted dialog serves several operations (one per list row, save and delete), pass `operationKey`. Each key has its own lock, and the end of one does not
  unlock another. Without a key every opening counts as the same operation, which is the safe side. The key is only compared; it is never shown, logged or put in a `testID`.
* **Stale events.** A press belongs to the opening it was made for. A handler or a touch left over from an earlier opening (Confirm, Cancel, Android Back, escape) does nothing, even if that
  opening was for the same operation. An ordinary rerender (language, look, `loading`, new callbacks) keeps the opening, and its handlers use the latest props.
* **Four different lifetimes.**

  | What | Begins | Ends | Decides |
  |---|---|---|---|
  | Operation (`operationKey`) | with the owner's data | with the owner's data | which lock applies |
  | Opening | `visible` becomes true, or `operationKey` changes while visible | the next opening, or closing | whether a press counts |
  | Pending operation | `onConfirm` returns a promise | the promise settles; closing does not end it | whether that operation is busy |
  | Component | mount | unmount | how long the dialog remembers any of this |

  `visible` going false and true within one React update is not seen as a new opening.
* **Errors belong to the owner.** The dialog observes the promise only to learn that it ended, and never treats a failure as success: it does not close, call anything or report. Catch the
  error and show it. Because the promise is observed, the runtime does **not** report a forgotten error as an unhandled rejection. A synchronous exception is passed on to the caller.
* **Limits.** The lock lives as long as the mounted component. After an unmount, on another screen or in another dialog, the **feature** prevents a repeat with its idempotency key and
  mutation state; it decides whether reopening makes sense. Taps that land while the dialog fades out are ignored.

**`AmountField`.** The Clear button exists only while there is something to clear and the field can be edited. The text is never converted; see [09 §6](09-ui-engineering-standards.md#6-financial-presentation).

**Focus.** Give every overlay a `returnFocusRef`. If the action removes the opener (hiding a widget), keep the overlay mounted and pass the control that replaces it in the same update.

### 1.4 Privacy boundary

* **Presenters** prepare safe data; **components** render it and hide it again if a caller forgot; the **feature** decides when `hideAmounts` is on.
* Free text a caller passes (`title`, `subtitle`, `label`, `note`, `helper`, `error`, option labels) is **not** searched for numbers: a filter would damage dates, counts and names and still miss
  words. Do not put an amount or a percentage in it. `ProgressBar` does not trust its `label` at all in privacy mode, because that is where a percentage was once passed.
* A title typed by the user ("Save 5000") is shown as typed. Hiding user-written names is a product decision, not made here.
* Text being typed into `TextField` and `AmountField` stays visible, otherwise it could not be checked.
* Dates and periods stay visible. The gallery's badge examples are fixed words attached to nobody's data.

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
