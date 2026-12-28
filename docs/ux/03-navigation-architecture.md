# VF-UX-ARCHITECTURE-001 — 03 Navigation architecture

Target Expo Router architecture for the installed stack: **Expo SDK 58, `expo-router` 58.0.33, React Native 0.88, `react-native-screens` 4.30,
typed routes on**. API names below were checked in `node_modules/expo-router/build` (`Tabs`, `Stack.Protected`, `usePreventRemove`,
`router.dismissTo`, `formSheet` presentation). Items that depend on behaviour not provable from types are listed as **spikes** in §15 and must be
verified in phase F1 on a real device before the rest of the plan relies on them.

Official references: [Expo Router tabs](https://docs.expo.dev/router/advanced/tabs/), [protected routes](https://docs.expo.dev/router/advanced/protected/),
[modals](https://docs.expo.dev/router/advanced/modals/), [shared routes](https://docs.expo.dev/router/advanced/shared-routes/),
[common navigation patterns](https://docs.expo.dev/router/basics/common-navigation-patterns/), [linking](https://docs.expo.dev/linking/overview/).

## 1. Decisions in one table

| # | Decision | Reason |
|---|---|---|
| N1 | Five-tab bottom `Tabs` navigator inside the signed-in group; the five hub screens are the **only** screens inside it. | HIG and Material allow 3–5 destinations; the 5 hubs map one-to-one to [01 §2](01-information-architecture.md). |
| N2 | Every other screen (details, lists beyond a hub, forms, sheets) is a sibling of `(tabs)` in the `(app)` **Stack**, so each screen is **one file with one URL** and is opened identically from any tab. | Brief: "avoid duplicating screens across tabs". Tabs stay mounted underneath, so tab state and scroll position are preserved without per-tab stacks. |
| N3 | The tab bar is hidden while a pushed screen is open. | Consequence of N2. See the trade-off in §6. |
| N4 | Create and edit forms use modal presentation; Quick add uses a form sheet. | HIG sheets / Material dialogs: transient tasks do not belong in the back stack of a hub. |
| N5 | Public auth routes stay at the root with unchanged URLs; `Stack.Protected` stays the only guard. | Already tested (`auth-mf4-structure`, `navigation-intent`, `not-found`). |
| N6 | URLs never carry money, tokens or e-mail. Identity goes in path segments, not query strings. | `navigationIntent` keeps only a sanitised path and drops the query ([§13](#13-deep-links-session-expiry-logout-unknown-routes)). |

## 2. Root navigation and session initialisation (unchanged)

`app/_layout.tsx` wraps the tree in `AuthProvider` → `SessionScope` → `RulesEvaluationHost` → `AuthLinkHost` → `RootNavigator`. `useRootRoute()` yields one of
`loading | signed-out | recovery | app`. `loading` renders a spinner; the other three each enable exactly one `Stack.Protected` group.

```mermaid
stateDiagram-v2
  [*] --> loading
  loading --> signed_out: no session
  loading --> app: valid session
  signed_out --> app: sign in
  signed_out --> recovery: recovery link
  recovery --> signed_out: cancel / password set (sign-in)
  app --> signed_out: log out, 401, server invalidation
  signed_out --> app: re-auth same user, restore saved path
```

The cold start never shows protected content before `loading` ends. This is the existing behaviour and the target keeps it byte for byte.

## 3. Authenticated and unauthenticated routes

| Group | Guard | Routes |
|---|---|---|
| public | `route === "signed-out"` | `/sign-in`, `/sign-up`, `/check-email`, `/forgot-password` |
| recovery | `route === "recovery"` | `/reset-password` |
| app | `route === "app"` | everything under `(app)` |
| always | none | `+not-found`, `+native-intent` |

## 4. Target file tree

New files are marked **NEW**; moved ones **MOVE**. Full per-file table in §11.

```text
app/
  _layout.tsx                       KEEP   root Stack + Protected groups
  +native-intent.ts  +not-found.tsx KEEP
  sign-in.tsx sign-up.tsx check-email.tsx forgot-password.tsx reset-password.tsx   KEEP
  (app)/
    _layout.tsx                     REWRITE  Stack; every screen registered with a user-facing title
    (tabs)/
      _layout.tsx                   NEW      <Tabs> + Quick add button
      index.tsx                     MOVE     Home            URL /
      activity.tsx                  NEW      Activity        URL /activity   (?type=expense|income|transfer)
      accounts.tsx                  MOVE     Accounts        URL /accounts
      planning.tsx                  NEW      Planning hub    URL /planning
      insights.tsx                  NEW      Insights        URL /insights   (?view=overview|spending)
    quick-add.tsx                   NEW      form sheet
    settings.tsx                    NEW
    financial-plan.tsx              MOVE     from goals/planning.tsx
    bills/ index.tsx new.tsx links.tsx [id]/edit.tsx [id]/date/[dueDate].tsx      MOVE from goals/bills/*
    expenses/ new.tsx (NEW) [id].tsx
    income/ new.tsx [id]/edit.tsx
    transfers/ new.tsx
    accounts/ new.tsx [id]/index.tsx [id]/edit.tsx
    budgets/ index.tsx new.tsx [id]/edit.tsx
    categories/ index.tsx new.tsx [id]/edit.tsx
    goals/ index.tsx new.tsx priorities.tsx [id]/index.tsx [id]/edit.tsx
    receipts/ upload.tsx [id].tsx
    rules/ index.tsx new.tsx history.tsx [id]/index.tsx [id]/edit.tsx [id]/preview.tsx
    inbox/ index.tsx alerts.tsx proposals/[id].tsx
```

`(tabs)` is a group, so it adds no URL segment: Home stays `/`, and `/accounts` keeps resolving to the Accounts list (now the tab) while
`/accounts/[id]` and `/accounts/new` remain Stack screens. This depends on Expo Router accepting a file `(tabs)/accounts.tsx` next to a
directory `accounts/` in the parent group: **spike S1**.

```mermaid
flowchart LR
  ROOT["Root Stack"] --> PUB["public: sign-in, sign-up, check-email, forgot-password"]
  ROOT --> REC["recovery: reset-password"]
  ROOT --> APP["(app) Stack"]
  APP --> TABS["(tabs)"]
  TABS --> T1["Home /"]
  TABS --> T2["Activity /activity"]
  TABS --> T3["Accounts /accounts"]
  TABS --> T4["Planning /planning"]
  TABS --> T5["Insights /insights"]
  APP --> DET["shared details: accounts/[id], expenses/[id], income/[id]/edit, goals/[id], bills/*, rules/[id], inbox/*"]
  APP --> MOD["modals: */new, */edit, receipts/upload, quick-add (sheet)"]
  APP --> GLB["global: settings, inbox, categories"]
```

## 5. Bottom tabs

`(tabs)/_layout.tsx` renders `Tabs` with `screenOptions={{ headerShown: true }}` per tab (large title for Home/Activity/Accounts/Planning/Insights, see [05](05-ux-requirements.md)).

| Tab | Route | Icon label | Header actions | Content |
|---|---|---|---|---|
| Home | `/` | "Home" | Inbox bell (attention indicator, C7), Settings | [01 §4](01-information-architecture.md) rows 28, 32–34 |
| Activity | `/activity` | "Activity" | Scan receipt | segmented control Expenses / Income / Transfers |
| Accounts | `/accounts` | "Accounts" | Add account | Account list |
| Planning | `/planning` | "Planning" | Inbox bell | hub rows: Budgets, Goals, Bills, Financial plan, Rules |
| Insights | `/insights` | "Insights" | none | segmented control Overview / Spending |

Rules: tabs are `lazy` (default) and are **never unmounted on blur**, which preserves local state (segment, expanded sections), TanStack Query caches and scroll
position. `backBehavior: "initialRoute"` so Android hardware back from any tab returns to Home before the app exits (Material and Android convention for
bottom navigation, [Material navigation bar](https://m3.material.io/components/navigation-bar/guidelines)). Tapping the active tab scrolls its list to the top
(`useScrollToTop`). Tab titles are identical to the screen titles; a badge is never used for the Inbox (C7: no counts). `NativeTabs` is still
`unstable-native-tabs` in this SDK and is **not** used.

## 6. Stacks and shared detail screens

The `(app)` Stack hosts `(tabs)` as its first screen (`headerShown: false`) and every other screen with a registered, human title (fixes F5). A detail
screen is opened with `router.push`; its back button returns to the exact hub and scroll position it came from because the tab screen stayed mounted.

Trade-off of N2/N3 (stated openly): Apple's guidance is to keep the tab bar visible while navigating inside a tab
([HIG: Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)). With one Stack above the tabs, the bar disappears on a pushed detail. The
alternative, a Stack per tab with shared routes for the ~8 cross-tab screens (expense detail, account detail, goal detail, bill, rule, inbox…), keeps the bar but
duplicates route registration and makes a deep link land in an arbitrary tab (`shared-routes` resolves to the first group). Recommendation: N2, because of
single-file screens, deterministic URLs and far fewer route moves (most existing paths and the tests that name them stay valid). **Owner decision D-01.**

| Shared screen | Opened from |
|---|---|
| `accounts/[id]` | Home account rows, Accounts tab, transfer form return |
| `expenses/[id]` | Activity, Home recent activity, bill date screen ("View expense"), receipt confirmation |
| `income/[id]/edit` | Activity, Home recent activity |
| `goals/[id]` | Planning › Goals, Home goal progress, rule detail |
| `bills/[id]/edit`, `bills/[id]/date/[dueDate]` | Planning › Bills, Home upcoming payments |
| `rules/[id]` | Planning › Rules, Inbox |
| `inbox/*` | bell on Home and Planning |

## 7. Modal forms

Presentation is set in `(app)/_layout.tsx`, not inside screens.

| Presentation | Screens |
|---|---|
| `modal` (iOS page sheet; Android full screen with close) | every `*/new` and `*/edit` screen, `goals/priorities`, `rules/[id]/preview` |
| `formSheet`, `sheetAllowedDetents: "fitToContents"` | `quick-add` |
| `fullScreenModal` | `receipts/upload` (camera/photo flow) |
| `card` (push) | all detail and list screens |

Form contract: header has **Cancel** (left) and a primary action (right or bottom, [05 §3](05-ux-requirements.md#3-buttons-and-actions)); success calls
`router.back()` once and the originating list refreshes through the existing cache invalidation; a failed save keeps the form open with input intact.
The inline Expense creation form moves to `expenses/new` (F7). Android `formSheet` behaviour in `react-native-screens` 4.30 is **spike S2**; fallback is a
transparent modal with a bottom-anchored view.

## 8. Quick action sheet

A single "+" control, visible on Home, Activity and Accounts (not on Planning/Insights, whose primary actions are context specific). It opens
`/quick-add`, a form sheet with four large rows:

| Row | Destination | Prefill |
|---|---|---|
| Add expense | `/expenses/new` | none (Account preselected only when launched from an Account detail via `?accountId=`) |
| Add income | `/income/new` | same |
| Transfer | `/transfers/new` | `?fromAccountId=` when launched from an Account |
| Scan receipt | `/receipts/upload` | none |

Selecting a row replaces the sheet (`router.replace`) so Back from the form returns to the originating tab, not to the sheet. The button is rendered by
`(tabs)/_layout.tsx` above the tab bar, positioned from safe-area insets and the tab bar height (spike S3), minimum 56×56 pt, labelled "Add".
Planning and Insights show no "+".

## 9. Navigation parameters

Parameters are identifiers or enumerations only. Never an amount, token, e-mail, or free text.

| Route | Params | Kind | Notes |
|---|---|---|---|
| `/activity` | `type=expense\|income\|transfer` | query, optional, default `expense` | set with `router.setParams`; invalid value falls back to default |
| `/insights` | `view=overview\|spending` | query, optional | same rule |
| `/accounts/[id]`, `/expenses/[id]`, `/income/[id]/edit`, `/goals/[id]`, `/bills/[id]/edit`, `/rules/[id]`, `/inbox/proposals/[id]`, `/receipts/[id]` | `id` | path | UUID |
| `/bills/[id]/date/[dueDate]` | `id`, `dueDate` (`YYYY-MM-DD`) | **path** | replaces query params `obligationId`, `dueDate` so a restored path is complete |
| `/bills/new` | `schedule=monthly\|one_time` | query, optional | unchanged |
| `/expenses/new`, `/income/new` | `accountId` | query, optional | prefill |
| `/transfers/new` | `fromAccountId`, `toAccountId` | query, optional | prefill |
| `/rules/history` | `rule_id` | query, optional | unchanged |

A screen must treat a missing or malformed parameter as "not found", never crash (existing `record-not-found.ts` pattern).

## 10. Back navigation

| Concern | Behaviour |
|---|---|
| iOS swipe-back | native stack default on every pushed screen; disabled for a dirty form by `usePreventRemove` (§12). |
| Android hardware / gesture back | pops the Stack; on a tab, `backBehavior: "initialRoute"` goes to Home; from Home the OS exits. Predictive-back animation depends on Expo config and device OS (spike S4); behaviour, not animation, is the requirement. |
| Header back | native; **the in-body "Back to …" buttons are removed** (11 screens, [02 §7.2](02-screen-inventory.md#72-redundant-navigation)). Back title shows the previous screen's title (iOS). |
| After create | `router.back()`; the list is refreshed by existing invalidation. Exception: rule create → `router.replace` to the new rule (existing). |
| After delete | `router.back()`; a deleted detail must not refetch (existing `isDeleted` guard in `expense-detail-screen`). |
| After receipt confirm | `router.replace` to `/expenses/[id]` (existing). |
| Tab state | tabs stay mounted; segment, expanded sections and query data survive a push/pop and a tab switch. |
| Scroll position | preserved by the mounted tab screen; each segment list in Activity/Insights stays mounted once opened (hidden with `display: none`), so its position and paging survive a segment switch. |
| `router.dismissTo` | used to return to a known hub from deep flows (e.g. after posting a transfer from Quick add → Activity). |

## 11. Exact current-to-target route mapping

Actions: **KEEP** (file and URL unchanged), **MOVE** (file moves, URL may change), **RENAME** (URL changes), **MERGE** (content becomes part of another
screen), **REDIRECT** (old URL keeps resolving through a stub that renders `<Redirect>`), **RETAIN AS SHARED SCREEN** (kept, opened from several hubs).
Combined actions are joined with `+`. This table is checked against the file system by `tools/ux/validate-ux-architecture.mjs`: every route file under
`apps/mobile/app` must appear exactly once.

Redirect stubs exist only so that branches in flight, QA documents and an Expo Go session open during the migration keep working. **No build has been
distributed** (EAS is blocked, Expo Go only), so no external link to these paths exists; the stubs are deleted in phase F10 and the old URLs then resolve to
`+not-found`. The only external link contract, `valorfinis://auth/callback`, is untouched.

| Current route file | URL today | Action | Target | Note |
|---|---|---|---|---|
| `app/_layout.tsx` | root | KEEP | `app/_layout.tsx` | guards unchanged |
| `app/+native-intent.ts` | n/a | KEEP | same | auth links never become routes |
| `app/+not-found.tsx` | n/a | KEEP | same | |
| `app/sign-in.tsx` | `/sign-in` | KEEP | same | |
| `app/sign-up.tsx` | `/sign-up` | KEEP | same | |
| `app/check-email.tsx` | `/check-email` | KEEP | same | |
| `app/forgot-password.tsx` | `/forgot-password` | KEEP | same | |
| `app/reset-password.tsx` | `/reset-password` | KEEP | same | |
| `app/(app)/index.tsx` | `/` | MOVE | `app/(app)/(tabs)/index.tsx` | Home; URL unchanged; redesign F3 |
| `app/(app)/accounts/index.tsx` | `/accounts` | MOVE | `app/(app)/(tabs)/accounts.tsx` | Accounts tab; URL unchanged (spike S1) |
| `app/(app)/accounts/new.tsx` | `/accounts/new` | KEEP | same | modal |
| `app/(app)/accounts/[id]/index.tsx` | `/accounts/[id]` | RETAIN AS SHARED SCREEN | same | |
| `app/(app)/accounts/[id]/edit.tsx` | `/accounts/[id]/edit` | KEEP | same | modal |
| `app/(app)/analytics/index.tsx` | `/analytics` | MERGE + REDIRECT | Insights tab, view `spending` | stub → `/insights?view=spending` |
| `app/(app)/overview/index.tsx` | `/overview` | MERGE + REDIRECT | Insights tab, view `overview` | stub → `/insights?view=overview` |
| `app/(app)/budgets/index.tsx` | `/budgets` | KEEP | same | opened from Planning; title "Budgets" |
| `app/(app)/budgets/new.tsx` | `/budgets/new` | KEEP | same | modal |
| `app/(app)/budgets/[id]/edit.tsx` | `/budgets/[id]/edit` | KEEP | same | modal |
| `app/(app)/categories/index.tsx` | `/categories` | KEEP | same | entry moves to Settings |
| `app/(app)/categories/new.tsx` | `/categories/new` | KEEP | same | modal |
| `app/(app)/categories/[id]/edit.tsx` | `/categories/[id]/edit` | KEEP | same | modal |
| `app/(app)/expenses/index.tsx` | `/expenses` | MERGE + REDIRECT | Activity tab, segment `expense` | stub → `/activity?type=expense`; inline form splits to `expenses/new` |
| `app/(app)/expenses/[id].tsx` | `/expenses/[id]` | RETAIN AS SHARED SCREEN | same | register title "Expense" |
| `app/(app)/income/index.tsx` | `/income` | MERGE + REDIRECT | Activity tab, segment `income` | stub → `/activity?type=income` |
| `app/(app)/income/new.tsx` | `/income/new` | KEEP | same | modal |
| `app/(app)/income/[id]/edit.tsx` | `/income/[id]/edit` | RETAIN AS SHARED SCREEN | same | detail + edit; title "Income" |
| `app/(app)/transfers/index.tsx` | `/transfers` | MERGE + REDIRECT | Activity tab, segment `transfer` | stub → `/activity?type=transfer` |
| `app/(app)/transfers/new.tsx` | `/transfers/new` | KEEP | same | modal |
| `app/(app)/receipts/upload.tsx` | `/receipts/upload` | KEEP | same | full-screen modal; register title "Scan receipt" |
| `app/(app)/receipts/[id].tsx` | `/receipts/[id]` | KEEP | same | register title "Review receipt" |
| `app/(app)/goals/index.tsx` | `/goals` | KEEP | same | opened from Planning; bills card and plan button removed |
| `app/(app)/goals/new.tsx` | `/goals/new` | KEEP | same | modal |
| `app/(app)/goals/[id]/index.tsx` | `/goals/[id]` | RETAIN AS SHARED SCREEN | same | wording per [05 §7](05-ux-requirements.md#7-known-problems-and-recommendations) |
| `app/(app)/goals/[id]/edit.tsx` | `/goals/[id]/edit` | KEEP | same | modal |
| `app/(app)/goals/priorities.tsx` | `/goals/priorities` | KEEP | same | modal |
| `app/(app)/goals/planning.tsx` | `/goals/planning` | MOVE + RENAME + REDIRECT | `app/(app)/financial-plan.tsx` | stub → `/financial-plan` |
| `app/(app)/goals/bills/index.tsx` | `/goals/bills` | MOVE + RENAME + REDIRECT | `app/(app)/bills/index.tsx` | stub → `/bills` |
| `app/(app)/goals/bills/new.tsx` | `/goals/bills/new` | MOVE + RENAME | `app/(app)/bills/new.tsx` | modal |
| `app/(app)/goals/bills/[id]/edit.tsx` | `/goals/bills/[id]/edit` | MOVE + RENAME | `app/(app)/bills/[id]/edit.tsx` | modal |
| `app/(app)/goals/bills/links.tsx` | `/goals/bills/links` | MOVE + RENAME | `app/(app)/bills/links.tsx` | title "Linked expenses" |
| `app/(app)/goals/bills/occurrence.tsx` | `/goals/bills/occurrence?obligationId&dueDate` | MOVE + RENAME | `app/(app)/bills/[id]/date/[dueDate].tsx` | identity moves from query to path |
| `app/(app)/rules/index.tsx` | `/rules` | KEEP | same | opened from Planning |
| `app/(app)/rules/new.tsx` | `/rules/new` | KEEP | same | modal |
| `app/(app)/rules/[id]/index.tsx` | `/rules/[id]` | RETAIN AS SHARED SCREEN | same | |
| `app/(app)/rules/[id]/edit.tsx` | `/rules/[id]/edit` | KEEP | same | modal |
| `app/(app)/rules/[id]/preview.tsx` | `/rules/[id]/preview` | KEEP | same | title "Example" (C8) |
| `app/(app)/rules/history.tsx` | `/rules/history` | KEEP | same | title "Rule history" |
| `app/(app)/inbox/index.tsx` | `/inbox` | KEEP | same | global |
| `app/(app)/inbox/alerts.tsx` | `/inbox/alerts` | KEEP | same | global |
| `app/(app)/inbox/proposals/[id].tsx` | `/inbox/proposals/[id]` | KEEP | same | global |

New files (not in the table above because they do not exist yet):

| New route file | URL | Purpose |
|---|---|---|
| `app/(app)/(tabs)/_layout.tsx` | n/a | Tabs and Quick add button |
| `app/(app)/(tabs)/activity.tsx` | `/activity` | Activity hub |
| `app/(app)/(tabs)/planning.tsx` | `/planning` | Planning hub |
| `app/(app)/(tabs)/insights.tsx` | `/insights` | Insights hub |
| `app/(app)/quick-add.tsx` | `/quick-add` | form sheet |
| `app/(app)/settings.tsx` | `/settings` | Profile and Settings |
| `app/(app)/expenses/new.tsx` | `/expenses/new` | split from the inline form |
| redirect stubs for `/expenses`, `/income`, `/transfers`, `/analytics`, `/overview`, `/goals/planning`, `/goals/bills` | as listed | removed in F10 |

Tally of the 50 rows (48 route files plus the root `_layout.tsx` and `+native-intent.ts`): **32 KEEP** (30 route files and those two), **5 RETAIN AS SHARED SCREEN**,
**2 MOVE** (Home, Accounts tab), **4 MOVE + RENAME** (bill form, bill edit, linked expenses, bill date), **2 MOVE + RENAME + REDIRECT** (bills list, financial plan) and
**5 MERGE + REDIRECT** (analytics, overview, expenses, income and transfers lists). The validator prints the exact tally from the table.

## 12. Unsaved form protection

One shared hook `useUnsavedChangesGuard(isDirty: boolean)` wraps `usePreventRemove(isDirty, ({ data }) => confirmDiscard(() => navigation.dispatch(data.action)))`.
`confirmDiscard` shows a destructive-style alert "Discard changes? / Keep editing / Discard". It covers header back, iOS swipe, Android hardware back and
sheet dismissal, because all of them go through `beforeRemove`. Rules: dirty = any field differs from its initial value; set clean **before** the success
`router.back()`; never active while a submit is in flight (the existing double-submit guard owns that state); not used on read-only screens. Applies to every
`*/new` and `*/edit` screen and the rule editor. Unit-test the dirty-state logic as a pure function; the interaction itself is a device check (UX-20, UX-17).

## 13. Deep links, session expiry, logout, unknown routes

| Concern | Behaviour |
|---|---|
| Scheme | `valorfinis://` (`app.json`). The only supported external link is `valorfinis://auth/callback` (confirm e-mail, recovery); `+native-intent` hands it to the auth handler and it never becomes a route or history entry. Expo Go cannot open this scheme (known, see `tools/local-auth/README.md`). |
| App-route deep links | Resolved by the file system once signed in. Not an MVP feature; none is advertised. A link opened while signed out lands on sign-in (guard) and is **not** restored (restore applies only to session expiry). |
| Password recovery | Recovery link → `route === "recovery"` → only `/reset-password` is reachable; cancel or success ends the session and lands on sign-in. Unchanged. |
| Session expiry (401 / server invalidation) | `route` becomes `signed-out`, the `(app)` group unmounts, `SessionScope` discards caches. `navigationIntent` has kept the last sanitised path (path only, ≤200 chars, 30 min TTL, same user only). After re-authentication it restores that path. **Change:** form paths (`/new`, `/edit`, `/quick-add`, `/upload`) are not stored and the parent screen is stored instead (an empty form would be restored with its input lost). This is a small pure-function change in `navigation-intent.ts` plus tests. |
| Logout | Settings › "Log out" calls the existing `signOut()`; same path as expiry except nothing is restored. No confirmation (not destructive; HIG discourages confirming sign-out). |
| Tab restore after login | A fresh `(tabs)` mounts on Home; tab state is not persisted across sessions. |
| Unknown route | `+not-found` is unchanged: "Go to start" targets `/` (app), `/sign-in` (signed out) or `/reset-password` (recovery) and can never land on another unmatched path. |

## 14. Compatibility: tests, documents, links

| Item | Dependency | Required change | Phase |
|---|---|---|---|
| `src/features/mf3-screen-coverage.test.ts` | `docs/mvp/mf3-screen-checklist.md` must list every route file (including layouts excluded) exactly once, 11 columns, status `done`; each "yes" must be visible in the screen source | update the checklist **in the same commit** as any route move/add/delete; add rows for new routes; stubs count as routes (class `redirect`) until F10 | every phase that changes a route |
| `docs/mvp/screen-state-and-design-requirements.md`, `docs/modules/mobile-api-client.md` | reference the checklist | point to the final route names | F10 |
| `planning/planning-wiring.test.ts` | reads `app/(app)/goals/planning.tsx`, expects `href="/goals/planning"` in the Goals screen | update paths to `/financial-plan` and the Planning hub | F6 |
| `future-obligations/future-obligation-wiring.test.ts`, `…link-wiring.test.ts` | `href="/goals/bills"`, `"/goals/bills/links"` | update to `/bills`, `/bills/links` | F6 |
| `financial-rules/rule-preview-screen.test.ts`, `rule-history-screen.test.ts`, `financial-rule-actions.test.ts`, `inbox-screens.test.ts` | read route files and `href="/rules/history"` | rule routes are KEEP; only the Dashboard entry assertions move | F3, F6 |
| `financial-rules/inbox-indicator.test.ts` | asserts the Dashboard `<Link href="/inbox"` block | re-point to the Home header bell | F3 |
| `goals/goal-savings-overview-section.test.ts` | `href="/goals/priorities"` ordering | unchanged route; verify | F6 |
| `auth/navigation-intent.test.ts`, `navigation/not-found.test.ts`, `auth/auth-mf4-structure.test.ts` | path sanitising, targets, sign-in hrefs | extend for the form-path rule; others unchanged | F1, F9 |
| Typed routes | `typedRoutes: true` | stale `href` strings must fail type-check once the generated types are produced in CI; confirm this in F1 (spike S5) | F1 |
| QA documents referencing paths | `docs/mvp/*` | update only where a path is quoted | F10 |

**New lightweight test** (F1): `src/features/navigation/route-manifest.test.ts`, a pure test over the file system and `(app)/_layout.tsx` source asserting (1) every route
file under `(app)` that is a screen is registered, (2) no registered title contains `/`, `[` or `]`, (3) every route is covered by the checklist. It is a
**structural** test: it proves registration and naming, never that a user can navigate.

## 15. Spikes (must be settled in F1, on a device, before the plan proceeds)

| ID | Question | Pass condition | If it fails |
|---|---|---|---|
| S1 | `(tabs)/accounts.tsx` coexisting with `accounts/[id]`, `accounts/new` | `/accounts`, `/accounts/new`, `/accounts/<id>` resolve correctly; typed routes compile | rename the tab route to `/accounts-overview` hub or move detail under `/account/[id]` (one-line change to the mapping) |
| S2 | `formSheet` on iOS and Android for Quick add | opens with fit-to-contents detent, dismisses, Back returns to the tab | transparent modal with a bottom view |
| S3 | Tab bar height for positioning the "+" button | button sits above the bar on small and large phones, with large text | fixed offset + safe-area inset |
| S4 | Android predictive back | back from a pushed screen and from a tab behaves as §10 | accept non-animated back |
| S5 | Typed routes in CI | a deleted route makes `tsc` fail | add the route-manifest test as the guard |
| S6 | `usePreventRemove` blocks iOS swipe and sheet drag on a dirty modal | gesture blocked, alert shown | `gestureEnabled: false` while dirty |
