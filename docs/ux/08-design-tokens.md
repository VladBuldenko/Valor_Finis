# 08 Design tokens reference

Status: **IMPLEMENTED** and **TESTED** in Node, in `apps/mobile/src/ui/tokens` and `apps/mobile/src/ui/theme` (VF-UI-FOUNDATION-001, 001A).
On Hermes only the values listed in [07](07-graphite-standard.md#runtime-verification) are **RUNTIME VERIFIED**. No app screen consumes the tokens yet. Tables below are generated from the code and every colour
ratio is computed by `theme/contrast.ts`; `tokens.test.ts` fails if a permitted pair drops below its minimum, and `tools/ui/validate-ui-foundation.mjs` fails if a palette value is
not documented here. Read [07 Graphite standard](07-graphite-standard.md) first for scope and status legend.

**Single source of truth.** A global design decision changes in exactly one file:

| Decision | File |
|---|---|
| any raw colour | `tokens/colors.ts` (the only file allowed to contain `#RRGGBB`) |
| what a colour *means* (text, border, status, finance) | `theme/semantic-colors.ts` |
| type scale | `tokens/typography.ts` |
| spacing scale and layout roles | `tokens/spacing.ts` |
| radii, border widths | `tokens/shape.ts` |
| shadows | `tokens/elevation.ts` |
| touch targets, icon sizes, breakpoints | `tokens/sizing.ts` |
| durations, easing, reduced motion | `tokens/motion.ts` |
| opacity, z-order | `tokens/opacity.ts` |
| icons | `tokens/icons.ts` |

`graphite.ts` (first pass, PR #148) remains as a thin compatibility facade derived from these files; it holds no values.

## 1. Colour, level 1: primitive palette

Components never import these. Values marked **proposed** were not in the approved first palette and need owner confirmation (decision UI-D1 in [07](07-graphite-standard.md#owner-decisions)).

| Primitive | Value | Status |
|---|---|---|
| `palette.white` | `#FFFFFF` | approved |
| `palette.graphite.50` | `#F3F4F6` | approved (canvas) |
| `palette.graphite.100` | `#E7E9ED` | approved (divider) |
| `palette.graphite.400` | `#747B86` | approved (control outline) |
| `palette.graphite.600` | `#59616D` | approved (muted) |
| `palette.graphite.700` | `#3D434C` | **proposed** |
| `palette.graphite.900` | `#252930` | approved (ink) |
| `palette.green.50` | `#E6F1EB` | **proposed** tint |
| `palette.green.700` | `#24694F` | approved (goal) |
| `palette.amber.50` | `#F6EBDD` | **proposed** tint |
| `palette.amber.700` | `#89551F` | approved (attention) |
| `palette.red.50` | `#F7E6E7` | **proposed** tint |
| `palette.red.700` | `#A63338` | approved (danger) |
| `palette.blue.50` | `#E5EDF5` | **proposed** |
| `palette.blue.700` | `#345C85` | **proposed** (info only) |
| `palette.violet.50` | `#EEEAF5` | **proposed** tint |
| `palette.violet.700` | `#655093` | approved (assistant) |

## 2. Colour, level 2: semantic roles

Screens consume these. Each value is a primitive above (the overlay is the ink colour at the `backdrop` opacity).

| Role | Value |
|---|---|
| `background.primary` | `#F3F4F6` |
| `background.secondary` | `#FFFFFF` |
| `surface.default` | `#FFFFFF` |
| `surface.elevated` | `#FFFFFF` |
| `surface.sunken` | `#F3F4F6` |
| `text.primary` | `#252930` |
| `text.secondary` | `#3D434C` |
| `text.muted` | `#59616D` |
| `text.inverse` | `#FFFFFF` |
| `text.link` | `#252930` |
| `border.default` | `#E7E9ED` |
| `border.control` | `#747B86` |
| `border.focused` | `#252930` |
| `action.primary.background` | `#252930` |
| `action.primary.foreground` | `#FFFFFF` |
| `action.secondary.background` | `#FFFFFF` |
| `action.secondary.foreground` | `#252930` |
| `action.secondary.border` | `#747B86` |
| `action.tertiary.foreground` | `#252930` |
| `action.destructive.background` | `#A63338` |
| `action.destructive.foreground` | `#FFFFFF` |
| `action.disabled.background` | `#E7E9ED` |
| `action.disabled.foreground` | `#747B86` |
| `status.success.foreground` | `#24694F` |
| `status.success.surface` | `#E6F1EB` |
| `status.warning.foreground` | `#89551F` |
| `status.warning.surface` | `#F6EBDD` |
| `status.error.foreground` | `#A63338` |
| `status.error.surface` | `#F7E6E7` |
| `status.info.foreground` | `#345C85` |
| `status.info.surface` | `#E5EDF5` |
| `finance.income` | `#24694F` |
| `finance.expense` | `#252930` |
| `finance.savings` | `#24694F` |
| `finance.neutral` | `#3D434C` |
| `finance.attention` | `#89551F` |
| `finance.exceeded` | `#A63338` |
| `progress.track` | `#E7E9ED` |
| `progress.fill` | `#252930` |
| `progress.fillSavings` | `#24694F` |
| `progress.fillWarning` | `#89551F` |
| `progress.fillExceeded` | `#A63338` |
| `accent.assistant.foreground` | `#655093` |
| `accent.assistant.surface` | `#EEEAF5` |
| `overlay.backdrop` | `rgba(37, 41, 48, 0.48)` |

Meaning rules (also in [09 §6](09-ui-engineering-standards.md#6-financial-presentation)):

* **Green** = positive information (income, savings progress, success). **Red** = errors, destructive actions and exceeded limits. **Amber** = warnings and attention. **Violet** = the AI assistant only. **Blue** = informational notices only.
* An **expense is neutral** (`finance.expense` is the ink colour). A negative number is not automatically red.
* Colour is never the only carrier of meaning: every status colour is paired with text or an icon, and an exceeded progress bar is also announced in words.

## 3. Permitted colour pairs and measured contrast

Ratios are WCAG 2.2 relative-luminance contrast, computed in code. Minimum 4.5 for normal text, 3 for large text and for meaningful graphics and control boundaries
(SC [1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) and [1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)).
A pair that is not in this table is **not approved**: add it to `permittedColorPairs`, and the test proves it.

| Pair | Foreground | Background | Ratio | Minimum | Use |
|---|---|---|---|---|---|
| text.primary on canvas | `#252930` | `#F3F4F6` | 13.27 | 4.5 | all primary text |
| text.primary on card | `#252930` | `#FFFFFF` | 14.60 | 4.5 | all primary text |
| text.secondary on canvas | `#3D434C` | `#F3F4F6` | 9.06 | 4.5 | supporting text |
| text.secondary on card | `#3D434C` | `#FFFFFF` | 9.97 | 4.5 | supporting text |
| text.muted on canvas | `#59616D` | `#F3F4F6` | 5.69 | 4.5 | captions, placeholders |
| text.muted on card | `#59616D` | `#FFFFFF` | 6.26 | 4.5 | captions, placeholders |
| text.link on canvas | `#252930` | `#F3F4F6` | 13.27 | 4.5 | links (also underlined or with a role) |
| text.link on card | `#252930` | `#FFFFFF` | 14.60 | 4.5 | links (also underlined or with a role) |
| text.primary on background.secondary | `#252930` | `#FFFFFF` | 14.60 | 4.5 | text on a secondary surface |
| text.secondary on background.secondary | `#3D434C` | `#FFFFFF` | 9.97 | 4.5 | text on a secondary surface |
| text.muted on background.secondary | `#59616D` | `#FFFFFF` | 6.26 | 4.5 | text on a secondary surface |
| text.primary on surface.elevated | `#252930` | `#FFFFFF` | 14.60 | 4.5 | text on a secondary surface |
| text.secondary on surface.elevated | `#3D434C` | `#FFFFFF` | 9.97 | 4.5 | text on a secondary surface |
| text.muted on surface.elevated | `#59616D` | `#FFFFFF` | 6.26 | 4.5 | text on a secondary surface |
| text.primary on surface.sunken | `#252930` | `#F3F4F6` | 13.27 | 4.5 | text on a secondary surface |
| text.secondary on surface.sunken | `#3D434C` | `#F3F4F6` | 9.06 | 4.5 | text on a secondary surface |
| text.muted on surface.sunken | `#59616D` | `#F3F4F6` | 5.69 | 4.5 | text on a secondary surface |
| status.success.foreground on canvas | `#24694F` | `#F3F4F6` | 5.95 | 4.5 | positive text with icon/label |
| status.success.foreground on card | `#24694F` | `#FFFFFF` | 6.55 | 4.5 | positive text with icon/label |
| status.warning.foreground on canvas | `#89551F` | `#F3F4F6` | 5.64 | 4.5 | warning text with icon/label |
| status.warning.foreground on card | `#89551F` | `#FFFFFF` | 6.21 | 4.5 | warning text with icon/label |
| status.error.foreground on canvas | `#A63338` | `#F3F4F6` | 6.05 | 4.5 | error text with icon/label |
| status.error.foreground on card | `#A63338` | `#FFFFFF` | 6.66 | 4.5 | error text with icon/label |
| status.info.foreground on canvas | `#345C85` | `#F3F4F6` | 6.33 | 4.5 | informational text with icon/label |
| status.info.foreground on card | `#345C85` | `#FFFFFF` | 6.96 | 4.5 | informational text with icon/label |
| accent.assistant.foreground on canvas | `#655093` | `#F3F4F6` | 6.11 | 4.5 | AI action text/icon |
| accent.assistant.foreground on card | `#655093` | `#FFFFFF` | 6.73 | 4.5 | AI action text/icon |
| finance.income on canvas | `#24694F` | `#F3F4F6` | 5.95 | 4.5 | income amounts |
| finance.income on card | `#24694F` | `#FFFFFF` | 6.55 | 4.5 | income amounts |
| finance.expense on canvas | `#252930` | `#F3F4F6` | 13.27 | 4.5 | expense amounts |
| finance.expense on card | `#252930` | `#FFFFFF` | 14.60 | 4.5 | expense amounts |
| finance.savings on canvas | `#24694F` | `#F3F4F6` | 5.95 | 4.5 | savings amounts |
| finance.savings on card | `#24694F` | `#FFFFFF` | 6.55 | 4.5 | savings amounts |
| finance.neutral on canvas | `#3D434C` | `#F3F4F6` | 9.06 | 4.5 | neutral amounts |
| finance.neutral on card | `#3D434C` | `#FFFFFF` | 9.97 | 4.5 | neutral amounts |
| finance.attention on canvas | `#89551F` | `#F3F4F6` | 5.64 | 4.5 | attention amounts |
| finance.attention on card | `#89551F` | `#FFFFFF` | 6.21 | 4.5 | attention amounts |
| finance.exceeded on canvas | `#A63338` | `#F3F4F6` | 6.05 | 4.5 | exceeded-limit amounts |
| finance.exceeded on card | `#A63338` | `#FFFFFF` | 6.66 | 4.5 | exceeded-limit amounts |
| border.control on canvas | `#747B86` | `#F3F4F6` | 3.88 | 3 | input boundary |
| border.control on card | `#747B86` | `#FFFFFF` | 4.27 | 3 | input boundary |
| border.focused on canvas | `#252930` | `#F3F4F6` | 13.27 | 3 | focus ring |
| border.focused on card | `#252930` | `#FFFFFF` | 14.60 | 3 | focus ring |
| progress.fill on canvas | `#252930` | `#F3F4F6` | 13.27 | 3 | progress fill vs page |
| progress.fill on card | `#252930` | `#FFFFFF` | 14.60 | 3 | progress fill vs page |
| progress.fillSavings on canvas | `#24694F` | `#F3F4F6` | 5.95 | 3 | savings progress fill vs page |
| progress.fillSavings on card | `#24694F` | `#FFFFFF` | 6.55 | 3 | savings progress fill vs page |
| progress.fillWarning on canvas | `#89551F` | `#F3F4F6` | 5.64 | 3 | warning progress fill vs page |
| progress.fillWarning on card | `#89551F` | `#FFFFFF` | 6.21 | 3 | warning progress fill vs page |
| progress.fillExceeded on canvas | `#A63338` | `#F3F4F6` | 6.05 | 3 | exceeded progress fill vs page |
| progress.fillExceeded on card | `#A63338` | `#FFFFFF` | 6.66 | 3 | exceeded progress fill vs page |
| progress.fill on track | `#252930` | `#E7E9ED` | 12.01 | 3 | fill distinguishable from its track |
| progress.fillSavings on track | `#24694F` | `#E7E9ED` | 5.38 | 3 | fill distinguishable from its track |
| progress.fillWarning on track | `#89551F` | `#E7E9ED` | 5.11 | 3 | fill distinguishable from its track |
| progress.fillExceeded on track | `#A63338` | `#E7E9ED` | 5.48 | 3 | fill distinguishable from its track |
| action.primary text | `#FFFFFF` | `#252930` | 14.60 | 4.5 | primary button label |
| action.secondary text | `#252930` | `#FFFFFF` | 14.60 | 4.5 | secondary button label |
| action.secondary border | `#747B86` | `#FFFFFF` | 4.27 | 3 | secondary button boundary |
| action.tertiary.foreground on canvas | `#252930` | `#F3F4F6` | 13.27 | 4.5 | text-only button label |
| action.tertiary.foreground on card | `#252930` | `#FFFFFF` | 14.60 | 4.5 | text-only button label |
| action.destructive text | `#FFFFFF` | `#A63338` | 6.66 | 4.5 | destructive confirmation label |
| action.disabled text | `#747B86` | `#E7E9ED` | 3.51 | 3 | disabled label (WCAG exempts inactive controls; 3:1 kept for legibility) |
| text.inverse on primary action | `#FFFFFF` | `#252930` | 14.60 | 4.5 | inverse text |
| status.success on surface | `#24694F` | `#E6F1EB` | 5.66 | 4.5 | success banner |
| status.warning on surface | `#89551F` | `#F6EBDD` | 5.28 | 4.5 | warning banner |
| status.error on surface | `#A63338` | `#F7E6E7` | 5.53 | 4.5 | error banner |
| status.info on surface | `#345C85` | `#E5EDF5` | 5.89 | 4.5 | info banner |
| text.primary on success surface | `#252930` | `#E6F1EB` | 12.61 | 4.5 | body text inside a banner |
| text.primary on warning surface | `#252930` | `#F6EBDD` | 12.41 | 4.5 | body text inside a banner |
| text.primary on error surface | `#252930` | `#F7E6E7` | 12.11 | 4.5 | body text inside a banner |
| text.primary on info surface | `#252930` | `#E5EDF5` | 12.35 | 4.5 | body text inside a banner |
| accent.assistant on surface | `#655093` | `#EEEAF5` | 5.68 | 4.5 | AI action chip |
| text.primary on assistant surface | `#252930` | `#EEEAF5` | 12.32 | 4.5 | text inside an AI card |

73 pairs. Each pair is tied to **roles**, not to values, so two roles that happen to share a colour are checked separately. Every semantic colour role must appear in a pair or in the exempt list (TEST):

* `border.default`: decorative divider; never the only boundary of a control.
* `overlay.backdrop`: translucent scrim; nothing is read through it.

These are contrast checks of the listed combinations only. They are **not** a statement of WCAG conformance.

**Not permitted** (also asserted by tests):

* `border.default` (1.22:1) as the only boundary of an interactive control. It is a decorative divider. Use `border.control` (4.27:1 on white, 3.88:1 on the canvas).
* `palette.graphite[400]` as text colour: 4.27:1 on white fails the 4.5:1 text requirement. It is for graphics only.
* The progress track as the only indicator: it is 1.22:1 against a card by design. The value is always printed and exposed to the screen reader.
* Any status colour without text or an icon.

What is **not** verified: contrast of text over photos, receipt images, user content, system dialogs, or the native keyboard; non-light appearance (dark mode is not implemented).

## 4. Typography

Fonts: **system fonts only** (San Francisco on iOS, Roboto on Android). Both cover Latin and Cyrillic, so English, German, Ukrainian and Russian render without a bundled font, and Dynamic Type and the Android font scale
apply. The first Graphite pass did not name a custom typeface; if one was approved in a design file that is not in the repository it is **UNVERIFIED** and a decision is needed (UI-D2).

| Role | Size / line height | Weight | Letter spacing | Default colour role | Tabular numerals |
|---|---|---|---|---|---|
| `displayAmount` | 38 / 46 | 700 | -0.5 | primary | yes |
| `largeAmount` | 30 / 38 | 700 | -0.3 | primary | yes |
| `amount` | 20 / 28 | 600 | 0 | primary | yes |
| `screenTitle` | 27 / 34 | 700 | -0.2 | primary | no |
| `sectionTitle` | 20 / 26 | 600 | 0 | primary | no |
| `cardTitle` | 17 / 24 | 600 | 0 | primary | no |
| `subtitle` | 16 / 22 | 500 | 0 | secondary | no |
| `body` | 16 / 24 | 400 | 0 | primary | no |
| `bodyEmphasized` | 16 / 24 | 600 | 0 | primary | no |
| `secondary` | 14 / 20 | 400 | 0 | secondary | no |
| `caption` | 12 / 16 | 400 | 0.2 | muted | no |
| `label` | 14 / 20 | 500 | 0 | secondary | no |
| `button` | 16 / 24 | 600 | 0 | by variant | no |
| `error` | 14 / 20 | 500 | 0 | error | no |
| `badge` | 12 / 16 | 600 | 0.2 | primary | no |

* Line height is at least 1.2 x size (TEST; `displayAmount`, the tightest, is 1.21). Whether any string is clipped on a device is **not** verified.
* **Button text has no default colour.** `textStyle()` does not accept `button`; use `buttonTextStyle(variant, { disabled })`, whose colours come from `buttonColors()` (`theme/buttons.ts`). Variants: `primary`, `secondary`, `tertiary` (text only), `destructive` (TEST: each label against its own background).
* Font scaling is **never disabled** (`fontScalingPolicy.unscaled` is empty and tested). Only `badge` and `caption` may declare a `maxFontSizeMultiplier` cap (1.3 and 1.6), because their boxes cannot grow.
* Financial amounts use `fontVariant: ["tabular-nums"]` where the platform font supports it, so digits align in columns. Support on each OS font is **UNVERIFIED on device**.
* Large amounts must **wrap or shrink within the card, never truncate** (a clipped amount is a wrong amount). Long titles wrap to two lines then truncate with an ellipsis only on non-financial text. On narrow screens (< 360) cards stay one column and a widget amount may use `adjustsFontSizeToFit` with a `minimumFontScale` of 0.75; below that it wraps.
* German words are long: tab labels are limited to 14 characters in every language (tested), and every container must grow vertically at 200 % text.

## 5. Spacing and layout

4-point foundation, 8-point rhythm. Callers use names, not numbers.

| Token | `none` | `xxs` | `xs` | `sm` | `md` | `lg` | `xl` | `xxl` | `xxxl` | `huge` | `max` |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Points | 0 | 4 | 8 | 12 | 16 | 20 | 24 | 32 | 40 | 48 | 64 |

Semantic layout roles (points):

| Role | Value |
|---|---|
| `screenHorizontal` | 16 |
| `screenVertical` | 16 |
| `section` | 24 |
| `cardPadding` | 16 |
| `financialCardPadding` | 20 |
| `cardGap` | 12 |
| `formField` | 16 |
| `buttonGap` | 8 |
| `iconGap` | 8 |
| `listItemGap` | 8 |
| `headerGap` | 12 |
| `modalPadding` | 24 |
| `bottomNavigationClearance` | 16 |
| `safeAreaMinimum` | 8 |

* **Responsive classes** (`theme/layout.ts`) follow [Material 3 window size classes](https://developer.android.com/develop/ui/views/layout/window-size-classes) from `useWindowDimensions().width`: compact < 600, medium < 840, expanded >= 840. `isNarrowWidth` marks < 360. Ordinary dimensions are never computed from a hard-coded device size.
* Safe-area insets come from `react-native-safe-area-context` at runtime and are **added** to these values. The floating navigation (future) sits above the bottom inset and the keyboard; the last control on a scrolling screen stays reachable through `bottomNavigationClearance`.
* Landscape: the app is portrait-only today (`app.json`). Tablet and landscape are future work; `contentMaxWidth` (640) is reserved for them.

## 6. Shape and elevation

| Token | Value |
|---|---|
| `radius.card` / `shapeRoles.card` | 26 (approved) |
| `radius.control` / input / button | 13 (approved) |
| `radius.small`, `medium`, `large` | 8, 16, 20 |
| `shapeRoles.floatingNavigation`, `bottomSheetTop` | 26 |
| `radius.circle` (icon buttons, badges, progress bar) | 9999 |
| `borderWidth` | none 0, default 1, focus 2 |

Elevation is restrained (Graphite separates surfaces with tone and spacing first). iOS reads the shadow fields and Android reads `elevation`; each ignores the other.

| Level | shadow offset y | opacity | blur | Android elevation |
|---|---|---|---|---|
| `flat` | 0 | 0 | 0 | 0 |
| `surface` | 1 | 0.04 | 2 | 1 |
| `elevated` | 4 | 0.08 | 12 | 3 |
| `floating` | 8 | 0.12 | 20 | 8 |
| `overlay` | 12 | 0.16 | 28 | 16 |

Avoid: gradients, blur, stacked shadows, and shadows on every card. Rendering of shadows on both platforms is **UNVERIFIED on device**.

## 7. Interaction states, motion and sizing

* **States** (`interactionStates`): default, pressed (opacity 0.72), focused (2-unit ink border), selected (active icon and border), disabled (the `action.disabled` colours only, **no opacity**, so two dimming mechanisms cannot stack), loading (announced busy), success, warning and error (colour plus icon).
* **Motion** (`tokens/motion.ts`): durations short 120 ms, standard 200 ms, extended 320 ms (press feedback and overlay transition refer to them; the pressed opacity is defined only in `tokens/opacity.ts`); Material standard curves; press feedback is an opacity change, not a movement. `motionDuration(token, reduceMotion)` returns 0 when reduced motion is on, and every important state must remain readable without animation. The hook that reads the OS preference (`AccessibilityInfo.isReduceMotionEnabled`) belongs to the component layer (VF-UI-FOUNDATION-002) and is **not implemented**.
* **Sizing**: minimum touch target **48 x 48**, minimum gap **8**, control height 48 (comfortable 52), icons 16 / 20 / 24 / 32 / 48, floating navigation 64 high with 16 side and 12 bottom margins, progress bar 8 high.

## 8. Icons

One family, **Ionicons from `@expo/vector-icons`** (already a dependency, identical glyphs on iOS and Android). SF Symbols (`expo-symbols`) are iOS-only and are not mixed in. Navigation uses an outline glyph when inactive and the filled glyph when selected. `tokens.test.ts` checks every name against the installed glyph map, so a library upgrade that renames a glyph fails CI. No new icon dependency was added.

| Semantic name | Inactive / default | Active |
|---|---|---|
| `home` | `home-outline` | `home` |
| `activity` | `swap-vertical-outline` | `swap-vertical` |
| `accounts` | `wallet-outline` | `wallet` |
| `planning` | `flag-outline` | `flag` |
| `insights` | `stats-chart-outline` | `stats-chart` |
| `add` | `add` | `add` |
| `profile` | `person-circle-outline` | `person-circle` |
| `assistant` | `sparkles-outline` | `sparkles` |
| `menu` | `menu-outline` | `menu-outline` |
| `settings` | `settings-outline` | `settings` |
| `notifications` | `notifications-outline` | `notifications` |
| `details` | `chevron-forward` | `chevron-forward` |
| `more` | `ellipsis-horizontal` | `ellipsis-horizontal` |
| `edit` | `create-outline` | `create-outline` |
| `delete` | `trash-outline` | `trash-outline` |
| `close` | `close` | `close` |
| `back` | `chevron-back` | `chevron-back` |
| `search` | `search-outline` | `search-outline` |
| `filter` | `filter-outline` | `filter-outline` |
| `calendar` | `calendar-outline` | `calendar` |
| `receipt` | `receipt-outline` | `receipt` |
| `visibilityOn` | `eye-outline` | `eye-outline` |
| `visibilityOff` | `eye-off-outline` | `eye-off-outline` |

Icon-only buttons require a localized `accessibilityLabel` and a 48 x 48 target; an icon beside a visible label is hidden from the screen reader. The `AppIcon` component is future work.
