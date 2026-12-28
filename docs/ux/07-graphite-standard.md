# Graphite UI standard

Applies to new and migrated Valor Finis mobile surfaces. Read alongside [UX requirements](05-ux-requirements.md) and [journeys](04-user-journeys.md). Existing routes migrate as their feature changes. The first implementation covers static Home and expense form selectors. The palette and four-language widget labels are building blocks for subsequent screens.

## Ownership and reuse

- Keep routes thin. They resolve navigation parameters and compose a feature screen. Screens orchestrate queries and mutations. Feature adapters map API results to view state. UI components accept display values and callbacks. No router, API, credentials, account lookup or financial calculations inside shared visual primitives.
- Use [semantic tokens](../../apps/mobile/src/ui/graphite.ts) for new styles. Change a role once. Keep brand colors out of feature styles. Dividers are decorative only. Use outline for necessary control boundaries. Verify contrast on every added or tinted background.
- Check existing components before adding a new one. Reuse QueryBoundary, InlineError, PagedListFooter and AccountPicker where applicable. Extract a shared primitive when two flows need the same interaction. Prefer typed variants to per-screen clones. Keep exceptions local and state the reason.
- Home uses the same widget frame for saving and spending. Provide title, period, primary value, target, progress, secondary values and three actions. Scope detail, assistant and menu to the selected entity. Global assistant has a separate context. Do not send financial data simply because the user opens a widget.
- Floating navigation respects safe areas and keyboard. Bottom padding must leave the last control fully reachable. Back returns to the originating tab and scroll position. Confirm before discarding dirty input. Preserve existing links and auth recovery. Do not change routing as part of styling.

## Language and access

- English (en) is primary and fallback. German (de), Ukrainian (uk) and Russian (ru) have equal coverage. Keep locale selection independent of currency. Use the existing locale source when present. New widget strings start in [graphite-copy](../../apps/mobile/src/ui/graphite-copy.ts). Supply complete messages, plural forms and localized accessible names, errors and confirmations. Never concatenate translated fragments. Apply locale-aware formatting at presentation time without changing decimal precision, currency or date-only semantics.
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

1. Run the Graphite tests from apps/mobile with node --experimental-strip-types --test src/ui/graphite.test.mjs. Run the normal mobile checks before merge. Check changed translations in all four languages.
2. On isolated fixtures, open vf.home.expenses, locate vf.expense.screen and enter a title, amount, currency and date. Choose a fixture category and account. Submit twice rapidly via vf.expense.submit. Verify one expense and one financial effect. Navigate back and verify the updated overview.
3. Check invalid amount, offline retry, session expiry, account switch, keyboard, native back and large text. Inspect the active native accessibility tree for selector collisions and localized labels. Record platform, locale, scenario and outcome. Source checks alone cannot prove interaction.
4. Stop when the changed journeys pass and the remaining limitations are recorded. Keep the 20-journey acceptance pass for the final integrated app.
