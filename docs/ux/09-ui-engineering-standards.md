# 09 UI engineering standards

Applies to every new or migrated Valor Finis mobile surface. Status legend and scope: [07](07-graphite-standard.md). Token values: [08](08-design-tokens.md).
Each rule below says how it is enforced today: **TEST** (an automated test fails), **TOOL** (`tools/ui/validate-ui-foundation.mjs` fails), **REVIEW** (a human checks it), or **FUTURE** (needs a device run or later work).
`npm test` and CI do **not** run the TOOL checks yet (decision UI-D8).

Reference material read for this standard (these are guidance; compliance with any of them is **not** claimed beyond the checks named in this file):
[Apple HIG: accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) and [typography](https://developer.apple.com/design/human-interface-guidelines/typography);
[Material 3 structure](https://m3.material.io/foundations/designing/structure) and [accessible design](https://m3.material.io/foundations/accessible-design/overview);
[WCAG 2.2](https://www.w3.org/TR/WCAG22/); [React Native accessibility](https://reactnative.dev/docs/accessibility); [Expo SDK 58 docs](https://docs.expo.dev/versions/v58.0.0/); [Expo Router](https://docs.expo.dev/router/introduction/);
[W3C internationalization Q&A](https://www.w3.org/International/questions/qa-i18n); [CLDR plural rules](https://cldr.unicode.org/index/cldr-spec/plural-rules);
[Design Tokens Community Group format](https://www.designtokens.org/tr/drafts/format/); [OWASP MASVS](https://mas.owasp.org/MASVS/).
The tokens are **TypeScript objects, not DTCG JSON**; they borrow its two-level idea (primitive then semantic/alias). Exporting DTCG JSON is future work.

## 1. Engineering rules

| # | Rule | Enforced by |
|---|---|---|
| E1 | One source of truth per design decision ([08 table](08-design-tokens.md)). Raw `#RRGGBB` appears only in `tokens/colors.ts`. | TEST `foundation-architecture.test.ts` (foundation layer); legacy feature colours are only **reported** by TOOL |
| E2 | The foundation layer (`src/ui/{tokens,theme,localization,finance,testing}` and `test-ids.ts`) imports no React, React Native, Expo, router, API, storage, query or feature code. Pure data and pure functions. | TEST |
| E3 | No circular imports in the foundation layer. | TEST |
| E4 | Relative imports of node-tested modules use an explicit `.ts` extension (repository convention; makes the modules run under plain Node). | TEST |
| E5 | No financial calculation in a visual component or formatter. Formatters take backend decimal **strings** and return text. The only arithmetic is the clamped paint ratio of a progress bar. | TEST (formatters), REVIEW |
| E6 | No API call, navigation call or feature knowledge in a shared primitive; it receives values and callbacks. | TEST (E2), REVIEW |
| E7 | Prefer composition to inheritance; small focused modules; no abstraction without two real users. | REVIEW |
| E8 | Public exports go through `src/ui/index.ts` or a named module; no deep imports into another feature. | REVIEW |
| E9 | Types are strict. A translation key, a message parameter, an icon name and a typography role are types, not strings. | TEST (`tsc` and `@ts-expect-error` cases) |
| E10 | Existing screens keep working. Adopt the system when a screen is touched for another reason ([§9](#9-migration-strategy)). No mass refactor. | REVIEW |
| E11 | Errors shown to users come from `getUserFacingErrorMessage` (existing). Never `error.message`, a status code, a URL or a stack trace. | existing TEST `user-facing-error.test.ts` |
| E12 | No new dependency without owner approval. This task added none. | REVIEW |

## 2. Interaction standards

Business behaviour is **not** changed by the foundation; these are the conventions the component library and each migrated screen must implement, with the mechanism that already exists.

| Concern | Standard | Existing mechanism |
|---|---|---|
| Duplicate taps | A submit control ignores repeat presses for the life of the request and shows progress; a retry after a lost response reuses the same attempt | `lib/create-attempts.ts`, goal-transaction attempts, `client_request_id`; verified by unit tests, **not by a device double-tap** (journey UX-17) |
| Loading | Skeleton or labelled indicator per section; the header stays usable | `LoadingState`, `loadingA11y` |
| Retry | Every failed load has a Retry that re-runs the **read**, never a write | `QueryBoundary`, test `mf3-screen-coverage` |
| Form submission | Validate on blur and submit, message under the field in text, keep the input after failure, focus the first invalid field | per screen; **FUTURE** `TextField` |
| Destructive actions | Confirm naming the object and the consequence; destructive button never default; no confirmation for Log out | native `Alert` per screen today; `ConfirmDialog` exists ([contract](10-component-contracts-and-future-ui.md#13-behaviour-contracts)), not adopted by a screen yet |
| Unsaved changes | Intercept header back, iOS swipe and Android back on a dirty form | **not implemented anywhere today** (no `usePreventRemove`); designed in [03 §12](03-navigation-architecture.md#12-unsaved-form-protection) |
| Keyboard | Forms use `keyboardShouldPersistTaps="handled"`; dismiss on drag | existing TEST `keyboard-tap-forms.test.ts` |
| Back / focus / modals | Back returns to the originating tab and scroll position; a modal returns focus to the control that opened it | **FUTURE**; device check |
| Reduced motion | `motionDuration(token, reduceMotion)` is 0 when reduced | TEST; the OS-preference hook is **FUTURE** |

## 3. Localization standard

Status: **IMPLEMENTED** and **TESTED** as infrastructure plus foundation-level strings (49 keys). **No app screen uses the translator yet**; legacy screens contain English literals ([§9](#9-migration-strategy)).

**Three independent settings.** Interface language decides the words. Formatting region decides separators, percent spacing and date order. Account currency arrives with the amount from the backend. Changing one never changes another.

* **Languages:** `en` (primary and fallback), `de`, `uk`, `ru`. Adding one means: the locale in `supportedLocales`, a catalog typed as `Catalog`, a default region and month names, and plural rules; `tsc` and the catalog test point to what is missing.
* **Catalogs:** `localization/messages/en.ts` is the source; its keys define `MessageKey`, its `{placeholders}` define typed parameters. A missing or extra key fails `tsc`.
* **Placeholder contract** (`validateCatalogs`, TEST and TOOL): every text of a key, and every plural form in every language, uses exactly the placeholders of the English text (of its `other` form). Word order and the set of plural categories differ by language. Also reported: empty text, a missing or unknown plural category, a plural form without `{count}`.
* **API:** `createTranslator(locale).t("nav.home")`, `t("count.accounts", { count })`. Any BCP-47-like string is accepted and falls back to English. A key missing in a language falls back to English per key and calls `onMissing`; a key that exists nowhere returns the key itself.
* **Plurals:** English and German one/other; Ukrainian and Russian one/few/many/other; `pluralCategory` equals `Intl.PluralRules` in Node for 0..1500 (TEST). Hermes has no `Intl.PluralRules` (RUNTIME VERIFIED, [07](07-graphite-standard.md#runtime-verification)), which is why the rules are our own.
* **Never:** hard-code user-facing text in new UI; concatenate translated fragments; use translated text as an identifier, test id, storage key or business condition; vary behaviour by language; convert currency because of language or region.

**Formatting** (`localization/format.ts`, `regions.ts`). Input is a decimal or date **string**. Formatters take a language (meaning its default region) or a `FormattingContext` from `createFormattingContext(languageTag, regionTag?)`.

| Region | Number | Money | Percent | Date |
|---|---|---|---|---|
| `en-US` | `1,234,567.5` | `1,234,567.50 EUR` | `78.42%` | `Jan 5, 2026` |
| `en-GB` (default for `en`) | `1,234,567.5` | `1,234,567.50 EUR` | `78.42%` | `5 Jan 2026` |
| `de-DE` (default for `de`) | `1.234.567,5` | `1.234.567,50 EUR` | `78,42 %` | `5. Jan. 2026` |
| `de-AT` | `1 234 567,5` | `1.234.567,50 EUR` | `78,42 %` | `5. Jän. 2026` |
| `de-CH` | `1'234'567.5` | `1'234'567.50 EUR` | `78.42%` | `5. Jan. 2026` |
| `uk-UA` (default for `uk`) | `1 234 567,5` | `1 234 567,50 EUR` | `78,42%` | `5 січ. 2026 р.` |
| `ru-RU` (default for `ru`) | `1 234 567,5` | `1 234 567,50 EUR` | `78,42 %` | `5 янв. 2026 г.` |

* Spaces shown are no-break spaces. Money is always `number + ISO code`, never a symbol and never the regional currency pattern; `de-AT` groups money with `.` and other numbers with a space, as CLDR does. `de-CH` uses the apostrophe U+0027 (CLDR 48; older data wrote U+2019). Minus is U+2212.
* **Fallback:** an unsupported or missing region (`de-LU`, `en-CH`, `fr-FR`) uses the language's default region, never a neighbour.
* **Language and region differ** (English interface, Austrian region): numbers follow the region, dates follow the language.
* Calendar dates are never converted through a `Date` object. Accepted years are 0001 to 9999, the backend `date` type; year 0000 is rejected.
* TEST: separators, percent and every month are compared with `Intl` in Node for all seven regions. RUNTIME VERIFIED on Hermes iOS: money, percent and one date per region. Android: not verified.
* **Not implemented:** reading the device language or region, persisting a choice, a settings screen, re-rendering on a live switch (UI-D5). `expo-localization` is not installed.
* **Unverified:** the German, Ukrainian and Russian wording was written by the engineering agent and has **not been reviewed by a native speaker** (UI-D4).

## 4. Test identifier standard

Status: **IMPLEMENTED** and **TESTED**; partly adopted. `testID` should reach iOS as `accessibilityIdentifier` and Android as the view tag/resource id; that mapping is **not verified** (no automation tool runs against the app).

**Format.** `vf.<area>.<feature>.<element>` in lowercase `snake_case`, 2 to 5 segments after `vf`. Repeated elements: `<registered item base>.<instance key>`.

**One authority** (`src/ui/test-ids.ts`). It is the only place that registers or builds an identifier.

| Object | Meaning | Builder |
|---|---|---|
| `uiIds` | **wired**: applied to one native element (a test finds each in its screen; TOOL fails a second placement) | used directly |
| `uiScopes` | prefixes for shared state components | `scopeTestId(scope, part)`, `stateTestIds(scope)` |
| `uiPickerPrefixes` | prefixes a picker expands | `pickerTestId(prefix, "open" \| "clear" \| "close")` |
| `uiItemBases` | bases for rows and cards | `itemTestId(base, instanceKey)` |
| `reservedUiIds` | names for surfaces that do not exist yet; **must not appear in source** until wired (TEST) | none |

Builders accept only registered names (types, plus a runtime check that throws `TestIdError`). Errors and validator output carry a rule, a registry key or a file position and **never the rejected value** (TEST).

**Naming rules.** `staticIdProblems` rejects only what a pattern can see: bad format, `@`, UUID, runs of four or more digits, a segment ending in a multi-digit number, numeric-only segments, currency-code segments, token-like strings, non-ASCII. It **cannot** recognise a translated word or a personal name written in ASCII (`vf.home.speichern` is well formed). What keeps such names out is that an identifier must be registered, and that a reviewer reads every registry change. **REVIEW:** English, names the control's purpose, contains no data.

**What the validator checks in app source** (TOOL; `tools/ui/scan.mjs`: TypeScript syntax trees and name resolution inside one file).

*Approved origins.* Every `testID`, `testIDPrefix` and `testIDScope` value (JSX attribute, object property, `props.testID = …`) must trace to one of:

1. `uiIds`, `uiScopes`, `uiItemBases` or `uiPickerPrefixes` imported from the registry module (or from `src/ui`): renamed and namespace imports, literal element access and `const` aliases are followed. Modules are matched by resolved path, so another file called `test-ids` is not trusted;
2. a registry builder. Its scope, prefix or base must be a registry reference, a forwarded prop or a bare parameter; the key of `itemTestId` must come from `sessionInstanceKeys.keyFor` or a parameter named `instanceKey`;
3. **forwarding**: a value read from a function parameter under the name `testID`, `testIDPrefix` or `testIDScope`, passed on under the same name. This is safe for JSX callers because every attribute and property with those names is checked at the place that writes it;
4. a `const` or a function of the same file that leads only to 1–3.

Everything else fails, including what cannot be traced: domain data (`user.email`, `account.id`, `row["id"]`, also optional chaining, aliases and destructuring), `let`/`var`, imports from other modules, unknown helpers, `reservedUiIds`, strings, templates and concatenation. There is no list of sensitive names; only the origins above pass. Any string starting with `vf.` outside `src/ui` also fails.

*Roles.* An approved origin must also fit the prop that receives it. A scope, picker prefix or item base is **not** a complete identifier: two rows given the same base would be indistinguishable.

| Prop | Accepts | Rule when it does not fit |
|---|---|---|
| `testID` | a `uiIds` entry, a builder result, a forwarded `testID` | `incomplete-identifier` |
| `testIDScope` | a `uiScopes` entry, a forwarded `testIDScope` | `wrong-identifier-role` |
| `testIDPrefix` | a `uiPickerPrefixes` element or the `uiIds` entry registered there, a forwarded `testIDPrefix` | `wrong-identifier-role` |

The validator does not know which `uiIds` entries are registered prefixes; `TestIdPickerPrefix` (`tsc`) and `pickerTestId` (runtime) enforce that.

*Presence.* For an interactive element the value is classified as:

| Class | Example | Counts as having an id |
|---|---|---|
| present | `uiIds.expense.title` | yes |
| optional forwarding | `testID`; `testIDPrefix ? pickerTestId(testIDPrefix, "open") : undefined` | yes |
| not always present | `isEditing ? uiIds.expense.title : undefined` | **no** |
| absent | `undefined`, `null`, `false`, `""`, and any wrapper or branch combination of them | **no** |

A **screen** control needs an id that is always there. A **shared component** may lack one when its caller passes no scope or prefix: the absence is accepted only when the condition reads that forwarded prop (or the parameter the id is built from). Callers of the known wrappers `AccountPicker`, `RetryAction`, `LoadError`, `InlineError` and `QueryBoundary` are checked for it; callers of other components that forward are **REVIEW**.

*Interactive elements.* `Pressable` and `Touchable*` with a handler, the child of `<Link asChild>`, `TextInput`, `Button`, `Switch`, `Slider`, `RefreshControl`, `Text` with `onPress`, `Link`, and the wrappers above. A `Pressable` that only stops propagation is decorative.

*Library components* (`LIBRARY` in `scan.mjs`). An element that comes from `src/ui/components` is recognised through renamed and namespace imports, `const` aliases, conditions and `memo()`. It must always carry every id its controls need:

| Component | Required |
|---|---|
| `IconButton`, `TextField` | `testID` |
| `AmountField` | `testID` (the input) **and** `testIDScope` (its Clear button) |
| `SelectField`, `FinancialWidget`, `BottomSheet`, `ConfirmDialog`, `ErrorState` | `testIDScope` |
| `EmptyState` with an action, `ScreenContainer` with `onRefresh` | `testIDScope` |

For the composite components the same is required by their **types**, so `createElement`, a spread or a re-export, which the validator cannot follow, does not compile without them. `Button`, `IconButton`, `TextField` and a pressable `Card` are single controls: their `testID` is optional in the type and enforced by the validator only.

*Duplicates.* Each `uiIds.*` entry, and each id a component builds from a scope (`uiScopes.x.clear`, `uiScopes.x.sheet`, …), may be assigned to **one JSX element** in the app, however the reference is written. Two components may therefore share a scope only when they build different parts of it, as the loading, empty and error states of one section do. Forwarded scopes, prefixes, item bases and built row ids are not placements: rows are told apart by their instance keys. The check is about source, not the screen: two elements in mutually exclusive branches are still two placements (give one element the id, or two ids), while one element rendered twice (in a list or a reused component) is not detected. A registry id passed through an array of configuration objects is not counted.

**Legacy baseline** (`tools/ui/testid-baseline.json`). Elements that have no id today are listed by file, component, element and handler (no line numbers). A new one, a second copy of a listed one, or a listed one whose handler changed **fails**; give it an id. Entries may only be removed; adding one, including with `--update-baseline`, needs owner review. Unused entries are reported. `--inventory` prints the count per file. A removed legacy control replaced by another with the same component, element and handler is not noticed.

**Limits of static analysis.** It does not prove runtime values. Not seen: what a non-JSX caller puts into a forwarded prop (`user.testID` from data is accepted as forwarding); changes to an object through another reference or `Object.assign` onto it; a later `{...spread}` that overwrites an id; `createElement`; `Alert.alert` buttons; third-party internals. Also accepted although not proven: a condition that mixes a forwarded prop with an unrelated flag (`isEditing && testIDPrefix`) counts as optional forwarding; whether a registry path exists is left to `tsc`.

**Where each guarantee comes from**

| Layer | What it gives | What it does not |
|---|---|---|
| Types (`tsc`) | only registered names and branded instance keys reach builders | casts can lie |
| Runtime checks in builders | an unregistered name or malformed key throws without echoing it | nothing for ids not built by a builder |
| Validator (syntax) | origin, presence, duplicates, naming rules | runtime values |
| Review | meaning of new registry names, baseline changes, forwarding callers | — |
| Device / E2E | **FUTURE**: that `testID` reaches the platform and selectors resolve | not done |

**Instance keys.** `createInstanceKeys(salt).keyFor(kind, entityId, placement?)` hashes the ordered tuple `[salt, kind, entityId, placement]` (JSON serialization, so no delimiter can shift a value from one field into another) into `k<base36>`. The app uses one source, `sessionInstanceKeys`.

| Property | What is true |
|---|---|
| Lifetime | the salt is created once per app launch (JS runtime); sign-out does not rotate it; it changes on the next launch |
| Stability | same tuple, same key: rerender, reorder, filter, pagination, language change (TEST) |
| Placement | one entity gets a different key per placement |
| Uniqueness | **not guaranteed**: a 53-bit non-cryptographic hash can collide; none in a 5000-entity fixture |
| Opacity | the raw id does not appear in the key. This is **not** encryption, a credential or a security boundary; anyone who has the salt can test guesses |
| Randomness | Hermes in Expo Go has no `crypto.getRandomValues` (RUNTIME VERIFIED), so the salt comes from `Math.random` and is predictable (UI-D9) |
| Fixtures | a unit test passes a fixed salt. There is **no** way to inject a fixed salt into the running app, so end-to-end tests cannot predict row keys |

Pass only record ids as input. Never pass an amount, name, e-mail or token.

**Rules for use.** One element per id per rendered screen. Put the id on the native control. Keep ids separate from accessibility labels. A backdrop or sheet that wraps a list must set `accessible={false}`, otherwise iOS merges every row into one element (observed for the account picker). Never reuse a retired id. A test id never grants permission.

**Adopted so far:** Home navigation buttons, the expense form including its account and category rows, `testIDScope` on the shared state components (Home "This month" card). Everything else is in the baseline.

## 5. Accessibility standard

Checked in code: minimum target 48 x 48 and gap 8 (constants, TEST), contrast of every listed colour pair ([08 §3](08-design-tokens.md#3-permitted-colour-pairs-and-measured-contrast), TEST), line heights, no global font-scaling opt-out (TEST), unavailable and exceeded states spoken in words (TEST). **Everything else below is a requirement that needs a device or screen-reader run and is not verified by this task.**

| Topic | Requirement |
|---|---|
| Role and label | Every interactive element has `accessibilityRole` and a label in the selected language that includes its value ("Groceries, 45.00 EUR"). Icon-only buttons always have a label. Decorative icons are hidden. |
| State | Selected, disabled, busy (loading) and expanded are exposed with `accessibilityState`. A disabled primary action shows the reason in text. |
| Value and hint | Progress exposes its value as text (`presentProgress().accessibilityText`); hints only when the label is not enough. |
| Errors | Errors are announced (`accessibilityRole="alert"` / live region, as `QueryBoundary` already does) and linked to the field. Success is announced. |
| Focus after an overlay | Sent back to the opener when iOS reports the end of the closing animation (`Modal.onDismiss`; a 1 s timer only as a safety net) or, on Android, after 350 ms. Not sent when another overlay opened meanwhile, the same one was opened again, or the opener no longer exists: then the platform chooses. TEST for what is requested; what a screen reader does with it is a device check. |
| Focus | Reading order follows visual order; opening a modal moves focus into it and closing returns it to the opener; one element per card action (a card with three actions exposes three targets). |
| Text size | Support 200 % (Android) and the largest iOS accessibility size without clipping or horizontal scroll; containers grow vertically; amounts wrap. |
| Reduced motion | No essential information only in an animation. |
| Colour | Contrast per [08](08-design-tokens.md); a status is never colour only. |
| Hidden amounts | Hidden values are not spoken ([§6](#6-financial-presentation)). |

Test ids and accessibility labels stay separate ([§4](#4-test-identifier-standard)).

## 6. Financial presentation

Implemented in `finance/money-presentation.ts`, `finance/progress-presentation.ts` and `localization/format.ts`; TEST `finance-presentation.test.ts`, `format.test.ts`.

| Situation | Presentation |
|---|---|
| Positive | `1,234.50 EUR` (separators follow the formatting region), sign `positive`; colour chosen by the caller from the flow |
| Negative | `−45.00 EUR` (true minus); read aloud as "minus 45.00 EUR"; **not automatically red** |
| Zero | `0.00 EUR` is a value; `−0.00` is shown as zero |
| Missing (field absent) | `—`, read as "No amount"; never `0` |
| Unknown (malformed, bad currency, backend says unavailable) | `—`, read as "Amount unavailable"; never `0` |
| Hidden (privacy mode) | `••••`, read as "Amount hidden"; **no digits, currency or sign** in text, speech, ids or logs |
| Hidden, in a component | Three layers, each safe on its own: the **presenter** (`hidden: true`) produces no digits, status or fill; the **component** (`MoneyText`, `ProgressBar`, `FinancialWidget`) replaces whatever it was given while `GraphiteProvider hideAmounts` is on; the **feature** sets that switch and passes only names, not values, as free text |
| Large | full precision kept; the value wraps, never truncates |
| Decimals | exactly the backend's digits; no rounding, padding or `Number()` |
| Currency | always the account's ISO code after the number; never a symbol; **never converted or summed across currencies**; independent of the interface language |
| Percent | the backend's value (`78.42%`), may exceed 100; the painted bar is clamped, the text is not |
| Exceeded budget | `statusLabel` and speech say so, also when the percentage is missing; the bar uses `progress.fillExceeded`; the backend, not the UI, decides the status |
| Progress missing or invalid | `—`, read as "Progress unavailable"; no bar; never `0%` |
| Dates | calendar dates from strings; month-year headers; "As of {server date}" rather than a bare "today" |

Binding product rules from `docs/mvp/mvp-decision-record.md` still apply and are not relaxed here: no aggregate across accounts (Q10), no "total balance", "safe to spend" or "available cash" (C3), a reservation is an earmark and never a transfer (C2).

## 7. Security and privacy standard

Requirements for every component and screen. "Today" is what the repository already does (verified by reading the code); **gaps** are listed separately and are **not** introduced or fixed by this task (no authentication or backend change).

| Requirement | Today |
|---|---|
| No secrets in source; no private key in an `EXPO_PUBLIC_*` variable | Only `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPABASE_URL` and the Supabase **publishable** key are read; none is a secret by design. REVIEW. |
| No sensitive data in logs | One `console.error("Unable to restore Supabase session:", error)` in `auth-context.tsx`; its content is not guaranteed free of session data. No analytics or crash SDK is installed. |
| No tokens or financial data in test ids or labels | ids: registry-only construction and obvious-pattern checks (TEST, TOOL), the rest REVIEW; labels REVIEW |
| No raw backend exceptions to users | `user-facing-error.ts` maps failures to fixed messages (existing TEST) |
| Duplicate-submission protection | create attempts and idempotency keys exist (existing TEST); device double-tap not verified |
| Explicit confirmation for destructive actions | per screen today; `ConfirmDialog` exists (TEST) and no screen has adopted it |
| Expired session | `SessionScope` and `navigationIntent` handle it (existing TEST); the restore-path refinement is in [03 §13](03-navigation-architecture.md#13-deep-links-session-expiry-logout-unknown-routes) |
| Clear user state on logout | `SessionScope` remounts per user and `cache-isolation` is tested |
| Hidden amounts not disclosed | `presentMoney({ hidden: true })` emits no digits and library components enforce `hideAmounts` in every channel: text, label, value, hint, fill width, colour, status (TEST: two different amounts must render identically). [Boundary](10-component-contracts-and-future-ui.md#14-privacy-boundary); the product has no privacy-mode **switch** yet, and typed input is not masked |
| Analytics events | none exist; any future event needs an approved policy and must carry no personal or financial values |

**Gaps (not addressed here):**

1. **Session storage.** Supabase persists the session in `AsyncStorage` (`src/lib/supabase.ts`), which is not encrypted storage; `expo-secure-store` is not installed. OWASP MASVS-STORAGE expects sensitive data to use platform secure storage. Needs an owner decision and a dependency approval (UI-D6).
2. **No privacy/hide-amounts setting in the product** and no screen-capture or app-switcher snapshot protection.
3. **No certificate pinning** and no jailbreak/root detection (a conscious MVP position, undocumented until now).
4. **No unsaved-changes protection**, and the shared destructive dialog is not adopted by any screen.
5. The single `console.error` above should be reviewed.
6. No account-deletion endpoint (store requirement; see [06](06-frontend-implementation-plan.md#3-decisions-requiring-owner-approval) D-08).

## 8. Documentation status labels

Labels used in documents 07 to 10: **IMPLEMENTED** (code exists), **TESTED** (an automated test in Node checks it), **RUNTIME VERIFIED** (observed running on a device or simulator, see [07](07-graphite-standard.md#runtime-verification)), **DOCUMENTED REQUIREMENT** (written rule, not enforced by code), **FUTURE WORK** (planned). **APPROVED** / **PROPOSED** mark owner decisions; **UNVERIFIED** marks an unchecked assumption. §5 and §7 are documented requirements except where a line says otherwise.

## 9. Migration strategy

1. **Never rewrite a working screen only to restyle it.** Adopt the system when the screen is changed for another reason, and finish the screen: every colour, size, string and id on it moves together.
2. New foundation-layer code follows every rule above immediately (strict). Legacy code is only **reported**: `tools/ui/validate-ui-foundation.mjs` prints the count of hard-coded colours outside `src/ui` as a metric, and controls without an id that the baseline covers. It fails on: hand-written or unapproved ids, a new control without an id, an invalid or duplicate registry entry, an inconsistent catalog, missing documentation.
3. Order of adoption: shared components first (`query-states`, `paged-list-footer`, `AccountPicker`) via opt-in props, then screens that VF-UI-FOUNDATION-002 and the Home redesign touch, then the rest by tab ([06](06-frontend-implementation-plan.md)).
4. Strings: when a screen is migrated, its literals become catalog keys in four languages in the same pull request.
5. Ids: when a surface is wired, its reserved ids move to `uiIds` in the same commit and the wiring test covers them.
6. `graphite.ts` and `graphite-copy.ts` are compatibility facades. Delete them when no import remains.
7. Keep the existing behaviour tests green at every step; no business logic moves.

## 10. Developer checklist

Before opening a UI pull request:

- [ ] Colours, spacing, radii, type and icons come from tokens; no raw numbers or `#RRGGBB` in the screen.
- [ ] A new colour role or combination is in `permittedColorPairs` (or exempt with a reason) and the test passes.
- [ ] Button text uses `buttonTextStyle(variant, state)`.
- [ ] Every visible string is a catalog key present in `en`, `de`, `uk`, `ru` (plural forms where a count appears); `validateCatalogs` passes.
- [ ] Money, percent and dates go through the formatters; nothing is parsed with `Number()` or `Date`; missing is `—`, never `0`; currencies are never combined.
- [ ] Interactive elements have a registered id (the validator fails a new one without), role, localized label, state and a 48 x 48 target with 8 between neighbours.
- [ ] A list inside a backdrop or sheet keeps its rows reachable (`accessible={false}` on the wrappers).
- [ ] Repeated elements use `itemTestId` with an instance key; no index, raw id, amount or name in an id.
- [ ] Loading, empty, error-with-retry, partial and offline states exist; errors use the user-facing mapper.
- [ ] Destructive actions confirm; submit is guarded against double taps; unsaved input is protected.
- [ ] Nothing sensitive in logs, ids or accessibility text for hidden amounts.
- [ ] `tsc`, `npm run lint`, `npm test`, `node --experimental-strip-types --disable-warning=ExperimentalWarning tools/ui/validate-ui-foundation.mjs`, `node --test tools/ui/*.test.mjs` (both from the repository root; the flag is needed on Node 22.13, the CI version), `git diff --check` pass.
- [ ] Device checks for the changed journey are recorded (platform, locale, 200 % text, screen reader), not inferred from source.
