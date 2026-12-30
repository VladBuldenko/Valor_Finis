# Graphite UI standard

Applies to new and migrated Valor Finis mobile surfaces. Read alongside [UX requirements](05-ux-requirements.md) and [journeys](04-user-journeys.md). Existing routes migrate as their feature changes.

**Document map.** This file is the entry point (scope, status, decisions). The detail lives in:

| Document | Contents |
|---|---|
| [08 Design tokens](08-design-tokens.md) | palette, semantic colours, measured contrast, typography, spacing, shape, elevation, motion, sizing, icons |
| [09 UI engineering standards](09-ui-engineering-standards.md) | engineering rules, interaction, localization, test identifiers, accessibility, financial presentation, security and privacy, migration, checklist |
| [10 Component contracts and future UI](10-component-contracts-and-future-ui.md) | contracts for the 21 future components, floating navigation, Home widgets |

**Status legend.** IMPLEMENTED (code exists) / TESTED (automated Node test) / RUNTIME VERIFIED (observed on a device or simulator) / DOCUMENTED REQUIREMENT (written rule, not enforced) / FUTURE WORK. APPROVED / PROPOSED mark owner decisions; UNVERIFIED marks an unchecked assumption.

**What VF-UI-FOUNDATION-001 delivers (IMPLEMENTED):** typed design tokens and a Graphite theme in `apps/mobile/src/ui`; a four-language localization layer (en, de, uk, ru) with plural rules and string-based number, money, percent and date formatting; money and progress presentation; button colour variants; a test-identifier registry with central builders and opaque instance keys; test ids on the expense form's account and category rows and opt-in ids on the shared query-state components, wired for the Home "This month" card; a validator for identifier values and missing identifiers with a legacy baseline; the first-pass palette and copy (PR #148) kept as thin compatibility facades; unit tests and `tools/ui/validate-ui-foundation.mjs`.
**Used by the running app:** the test-id registry and builders, the two option-list accessibility fixes. Tokens, translator, formatters and presenters have **no app consumer yet**.
**Delivered later (VF-UI-FOUNDATION-002):** the component library and its development gallery ([10 §1](10-component-contracts-and-future-ui.md#1-component-contracts)).

**Not delivered:** the Home redesign, floating navigation, the AI assistant, translation of legacy screens, dark mode, any backend change.

<a id="runtime-verification"></a>
## Runtime verification

Run on an iOS 26.3 simulator (iPhone 17 Pro) in Expo Go, Hermes, with a temporary harness outside the repository, synthetic data, no backend.

* **RUNTIME VERIFIED:** token import and values; typography and colour resolution; button label colours; all contrast pairs computed on Hermes; catalog validation; the four translators with plural counts 1, 3, 5; missing, hidden and exceeded-without-number presentations; money, percent and a date for all seven regions; decimal precision beyond float; year 0000 rejected; instance keys (same as Node for the same tuple, no delimiter collision); scoped and row ids; `LoadError` and `AccountPicker` rendering; account rows exposed as separate accessibility elements.
* **Observed platform limits:** no `crypto.getRandomValues`, no `Intl.PluralRules`.
* **NOT verified:** `testID` as a native identifier; any signed-in screen, including Home and the expense form; the category list; Android; a physical device; a release build; screen reader; large text.

<a id="owner-decisions"></a>
## Owner decisions

| ID | Decision | Recommended default |
|---|---|---|
| UI-D1 | Confirm the **proposed** palette additions: secondary text `#3D434C`, the five 50-tint surfaces, and the informational blue `#345C85` | accept; they were chosen only by contrast measurement |
| UI-D2 | Typeface: system fonts only, or name an approved custom font | system fonts (nothing else is installed or referenced in the repository) |
| UI-D3 | Default region for English is `en-GB` (`29 Dec 2026`) when no supported region is given | accept |
| UI-D4 | Native-speaker review of the German, Ukrainian and Russian wording before release | required before beta |
| UI-D5 | Source of the interface language: device language through `expo-localization` (new dependency) or an in-app setting stored on the device | decide with the Settings task |
| UI-D6 | Move the Supabase session from `AsyncStorage` to secure storage (new dependency, MASVS-STORAGE) | plan before the first store build |
| UI-D7 | Where Home widget preferences are stored (device only, or a preference API) | device only for the first version |
| UI-D8 | Add `node --experimental-strip-types --disable-warning=ExperimentalWarning tools/ui/validate-ui-foundation.mjs` and `node --test tools/ui/*.test.mjs` to the mobile CI workflow (after `npm ci`) | accept; until then the identifier rules are not enforced in CI (the workflow was **not** edited) |
| UI-D9 | Instance-key salt uses `Math.random` on Hermes. Add a CSPRNG dependency (for example `expo-crypto`)? | accept `Math.random`: keys protect nothing and are not credentials |
| UI-D10 | A similar backdrop appears in 9 other feature files (found by style name, not run); their rows are probably merged the same way | fix as one small accessibility task with a device run |
| UI-D11 | Accept the generated legacy baseline of elements without ids | accept after review; it may only shrink |

## Ownership and reuse

- Keep routes thin. They resolve navigation parameters and compose a feature screen. Screens orchestrate queries and mutations. Feature adapters map API results to view state. UI components accept display values and callbacks. No router, API, credentials, account lookup or financial calculations inside shared visual primitives.
- Use the [semantic tokens](../../apps/mobile/src/ui/theme/semantic-colors.ts) ([reference](08-design-tokens.md)) for new styles. Change a role once. Keep brand colors out of feature styles. Dividers are decorative only. Use outline for necessary control boundaries. Verify contrast on every added or tinted background.
- Check existing components before adding a new one. Reuse QueryBoundary, InlineError, PagedListFooter and AccountPicker where applicable. Extract a shared primitive when two flows need the same interaction. Prefer typed variants to per-screen clones. Keep exceptions local and state the reason.
- Home uses the same widget frame for saving and spending. Provide title, period, primary value, target, progress, secondary values and three actions. Scope detail, assistant and menu to the selected entity. Global assistant has a separate context. Do not send financial data simply because the user opens a widget.
- Floating navigation respects safe areas and keyboard. Bottom padding must leave the last control fully reachable. Back returns to the originating tab and scroll position. Confirm before discarding dirty input. Preserve existing links and auth recovery. Do not change routing as part of styling.

## Language and access

- English (en) is primary and fallback. German (de), Ukrainian (uk) and Russian (ru) have equal coverage. Keep locale selection independent of currency. Use the existing locale source when present. New strings are catalog keys in [localization/messages](../../apps/mobile/src/ui/localization/messages/en.ts) ([standard](09-ui-engineering-standards.md#3-localization-standard)); `graphite-copy.ts` is a compatibility adapter. Supply complete messages, plural forms and localized accessible names, errors and confirmations. Never concatenate translated fragments. Apply locale-aware formatting at presentation time without changing decimal precision, currency or date-only semantics.
- Every interactive primitive forwards testID, accessibility role, localized label and state to its native target. A card with several actions exposes separate focusable actions. Provide accessible progress text and explicit over-limit text. Clamp the painted bar only. Missing data stays unavailable. Zero is a value.
- Reserve 48 by 48 logical units per touch target with 8 units separation. Preserve font scaling, allow wrapping and grow vertically. Never truncate a monetary value. Check small phones at 200% text and the largest iOS accessibility size. Verify focus order, modal focus return, keyboard submission and screen reader feedback.
- Require contrast of 4.5 to 1 for normal text and 3 to 1 for essential graphics and control boundaries. Include a text or icon cue with status colors.

## Data and failure handling

- Treat route parameters as untrusted. Enforce ownership on the backend. Clear screen state, pending callbacks, caches and assistant contexts on account change. Never show a previous user's information during loading.
- No secrets or personal financial values in selectors, analytics, crash reports, raw error messages or debug output. Mask amounts in accessibility text when privacy mode is active. Keep secrets server-side. Separate assistant history by authenticated user and authorized resource.
- Show loading, empty, error with retry, partial success and stale states intentionally. Reuse the existing mutation guard and idempotency key on uncertain retries. Preserve input after recoverable errors. Require confirmation for destructive actions. Removing a widget changes preferences only.

## Automation contract

Use [uiIds](../../apps/mobile/src/ui/test-ids.ts) for stable selectors. Format vf.area.element with optional action suffix. Keep IDs constant across language, theme, amount, order and copy changes. Do not reuse retired IDs for other actions.

- Give screen roots, navigation targets, form inputs, submit, dismiss, retry, important results and validation states IDs as each surface migrates. Avoid decorative nodes. Shared controls receive a caller-owned prefix. The expense account picker expands vf.expense.account to open, clear and close.
- Repeated controls require an opaque non-sensitive UI key scoped to the current session and entity, stable through sorting and pagination. Avoid array indices, labels, timestamps, account numbers, raw database IDs and random keys generated during render. Use controlled synthetic keys for fixtures. Distinguish two visible placements of the same entity.
- One active target per selector. Scope automation to the active route or modal. A testID never grants permission. Never use a machine identifier as the spoken accessibility label.

## Acceptance for each changed flow

1. Run `npm test` from apps/mobile (it includes `src/ui`) and `node --experimental-strip-types --disable-warning=ExperimentalWarning tools/ui/validate-ui-foundation.mjs` from the repository root. Run the normal mobile checks before merge. Check changed translations in all four languages.
2. On isolated fixtures, open vf.home.expenses, locate vf.expense.screen and enter a title, amount, currency and date. Choose a fixture category and account. Submit twice rapidly via vf.expense.submit. Verify one expense and one financial effect. Navigate back and verify the updated overview.
3. Check invalid amount, offline retry, session expiry, account switch, keyboard, native back and large text. Inspect the active native accessibility tree for selector collisions and localized labels. Record platform, locale, scenario and outcome. Source checks alone cannot prove interaction.
4. Stop when the changed journeys pass and the remaining limitations are recorded. Keep the 20-journey acceptance pass for the final integrated app.
