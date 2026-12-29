// Design tokens and theme: completeness, references, contrast, icon names.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createRequire } from "node:module";

import { colorOfRole, contrastExemptRoles, forbiddenColorUses, permittedColorPairs, contrastRatio } from "./theme/contrast.ts";
import { actionVariants, buttonColors } from "./theme/buttons.ts";
import { buttonTextStyle, graphiteTheme, interactionStates, textStyle } from "./theme/graphite.ts";
import { columnsFor, isNarrowWidth, windowSizeClass } from "./theme/layout.ts";
import { semanticColors } from "./theme/semantic-colors.ts";
import { palette, withAlpha } from "./tokens/colors.ts";
import { elevation } from "./tokens/elevation.ts";
import { icons, iconFamily } from "./tokens/icons.ts";
import { motion, motionDuration } from "./tokens/motion.ts";
import { opacity } from "./tokens/opacity.ts";
import { radius, shapeRoles } from "./tokens/shape.ts";
import { sizing } from "./tokens/sizing.ts";
import { layoutSpacing, spacing } from "./tokens/spacing.ts";
import { fontScalingPolicy, typographyRoles } from "./tokens/typography.ts";

const HEX = /^#[0-9A-F]{6}$/;

function leaves(value: unknown, path: string[] = []): { path: string; value: string }[] {
  if (typeof value === "string") {
    return [{ path: path.join("."), value }];
  }

  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => leaves(child, [...path, key]));
}

describe("primitive palette", () => {
  const primitives = leaves(palette);

  it("holds only valid uppercase #RRGGBB values, each exactly once", () => {
    for (const { path, value } of primitives) {
      assert.match(value, HEX, path);
    }

    const values = primitives.map((entry) => entry.value);

    assert.equal(new Set(values).size, values.length, "a primitive is defined twice");
  });

  it("keeps the approved Graphite reference values", () => {
    assert.equal(palette.graphite[50], "#F3F4F6");
    assert.equal(palette.white, "#FFFFFF");
    assert.equal(palette.graphite[900], "#252930");
    assert.equal(palette.green[700], "#24694F");
    assert.equal(palette.red[700], "#A63338");
  });

  it("withAlpha is strict about its inputs", () => {
    assert.equal(withAlpha("#252930", 0.5), "rgba(37, 41, 48, 0.5)");
    assert.throws(() => withAlpha("#25293" as `#${string}`, 0.5), RangeError);
    assert.throws(() => withAlpha("#252930", 1.2), RangeError);
  });
});

describe("semantic colours", () => {
  it("every leaf is a primitive value or the overlay derived from one", () => {
    const allowed = new Set(leaves(palette).map((entry) => entry.value));

    for (const { path, value } of leaves(semanticColors)) {
      if (path === "overlay.backdrop") {
        assert.match(value, /^rgba\(37, 41, 48, 0\.48\)$/);
        continue;
      }

      assert.ok(allowed.has(value), `${path} = ${value} is not a palette primitive`);
    }
  });

  it("defines every role the design system promises", () => {
    const paths = new Set(leaves(semanticColors).map((entry) => entry.path));

    for (const required of [
      "background.primary", "background.secondary", "surface.default", "surface.elevated",
      "text.primary", "text.secondary", "text.muted", "text.inverse",
      "border.default", "border.focused", "action.primary.background", "action.secondary.border",
      "action.disabled.background", "status.success.foreground", "status.warning.foreground",
      "status.error.foreground", "status.info.foreground", "finance.income", "finance.expense",
      "finance.savings", "finance.neutral", "progress.track", "progress.fill", "overlay.backdrop",
    ]) {
      assert.ok(paths.has(required), `missing semantic role ${required}`);
    }
  });

  it("an expense is neutral by default, not red", () => {
    assert.equal(semanticColors.finance.expense, semanticColors.text.primary);
    assert.notEqual(semanticColors.finance.expense, semanticColors.status.error.foreground);
  });
});

describe("colour contrast (WCAG 2.2 1.4.3 / 1.4.11)", () => {
  it("every permitted pair meets its minimum ratio", () => {
    assert.ok(permittedColorPairs.length >= 40);

    for (const pair of permittedColorPairs) {
      const ratio = contrastRatio(pair.foreground, pair.background);

      assert.ok(ratio >= pair.minimum, `${pair.id}: ${ratio.toFixed(2)} < ${pair.minimum}`);
    }
  });

  it("pair ids are unique", () => {
    const ids = permittedColorPairs.map((pair) => pair.id);

    assert.equal(new Set(ids).size, ids.length);
  });

  it("matches known reference ratios", () => {
    assert.equal(contrastRatio("#000000", "#FFFFFF").toFixed(2), "21.00");
    assert.equal(contrastRatio("#FFFFFF", "#FFFFFF").toFixed(2), "1.00");
    assert.equal(contrastRatio("#252930", "#FFFFFF").toFixed(1), "14.6");
  });

  // R-14: a role nobody paired is a role a token change could break unnoticed.
  it("every semantic colour role is paired or exempt with a reason", () => {
    const paired = new Set(permittedColorPairs.flatMap((pair) => [pair.foregroundRole, pair.backgroundRole]));

    for (const { path } of leaves(semanticColors)) {
      assert.ok(paired.has(path) || path in contrastExemptRoles, `${path} is neither paired nor exempt`);
    }

    for (const [role, reason] of Object.entries(contrastExemptRoles)) {
      assert.ok(!paired.has(role), `${role} is both paired and exempt`);
      assert.ok(reason.length > 10, role);
      assert.ok(colorOfRole(role), role);
    }
  });

  it("each pair's colours are resolved from its roles", () => {
    for (const pair of permittedColorPairs) {
      assert.equal(pair.foreground, colorOfRole(pair.foregroundRole), pair.id);
      assert.equal(pair.background, colorOfRole(pair.backgroundRole), pair.id);
    }

    for (const role of ["finance.expense", "finance.savings", "finance.neutral", "text.link"]) {
      assert.ok(permittedColorPairs.some((pair) => pair.foregroundRole === role), role);
    }

    for (const fill of ["progress.fillWarning", "progress.fillExceeded"]) {
      assert.ok(permittedColorPairs.some((pair) => pair.foregroundRole === fill && pair.backgroundRole === "progress.track"), fill);
    }

    assert.throws(() => colorOfRole("finance.nothing"), RangeError);
  });

  it("documented forbidden uses really fail", () => {
    assert.ok(contrastRatio(palette.graphite[400], palette.white) < 4.5, "graphite[400] must not be used for text");
    assert.ok(contrastRatio(palette.graphite[100], palette.white) < 3, "dividers are decorative");
    assert.ok(forbiddenColorUses.length >= 4);
  });
});

describe("typography", () => {
  const roles = Object.keys(typographyRoles);

  it("defines all 15 semantic roles", () => {
    assert.deepEqual(
      roles.sort(),
      [
        "amount", "badge", "body", "bodyEmphasized", "button", "caption", "cardTitle", "displayAmount", "error",
        "label", "largeAmount", "screenTitle", "secondary", "sectionTitle", "subtitle",
      ],
    );
  });

  it("keeps readable line heights and the approved size anchors", () => {
    for (const [name, spec] of Object.entries(typographyRoles)) {
      assert.ok(spec.lineHeight / spec.fontSize >= 1.2, `${name} line height too tight for Cyrillic/German`);
      assert.ok(spec.fontSize >= 12, `${name} below 12`);
    }

    assert.equal(typographyRoles.caption.fontSize, 12);
    assert.equal(typographyRoles.body.fontSize, 16);
    assert.equal(typographyRoles.sectionTitle.fontSize, 20);
    assert.equal(typographyRoles.screenTitle.fontSize, 27);
    assert.equal(typographyRoles.displayAmount.fontSize, 38);
  });

  it("financial amounts use tabular numerals and text does not", () => {
    for (const role of ["displayAmount", "largeAmount", "amount"] as const) {
      assert.deepEqual(textStyle(role).fontVariant, ["tabular-nums"]);
    }

    assert.equal(textStyle("body").fontVariant, undefined);
  });

  it("resolves default and overridden colours from the semantic palette", () => {
    assert.equal(textStyle("body").color, semanticColors.text.primary);
    assert.equal(textStyle("caption").color, semanticColors.text.muted);
    assert.equal(textStyle("error").color, semanticColors.status.error.foreground);
    assert.equal(textStyle("body", "secondary").color, semanticColors.text.secondary);
  });

  it("never disables font scaling globally", () => {
    assert.equal(fontScalingPolicy.default, "scale-with-system");
    assert.equal(fontScalingPolicy.unscaled.length, 0);
  });
});

describe("button text colour (R-06)", () => {
  // A text-only action has no fill: it is read on the page or on a card.
  const surfaces = [semanticColors.background.primary, semanticColors.surface.default];

  for (const variant of actionVariants) {
    for (const disabled of [false, true]) {
      it(`${variant}${disabled ? " disabled" : ""} label is readable on its own background`, () => {
        const colors = buttonColors(variant, { disabled });
        const style = buttonTextStyle(variant, { disabled });

        assert.equal(style.color, colors.foreground);
        assert.equal(style.fontSize, typographyRoles.button.fontSize);

        for (const background of colors.background ? [colors.background] : surfaces) {
          // Disabled labels are exempt from WCAG; 3:1 is kept for legibility.
          assert.ok(contrastRatio(style.color, background) >= (disabled ? 3 : 4.5), `${variant} on ${background}`);
        }
      });
    }
  }

  it("never produces the former white-on-white secondary label", () => {
    assert.notEqual(buttonTextStyle("secondary").color, buttonColors("secondary").background);
  });

  it("has no variant-less button text style", () => {
    assert.throws(() => textStyle("button" as "body"), RangeError);
    assert.throws(() => buttonTextStyle("ghost" as "primary"), RangeError);
  });
});

describe("spacing, shape, sizing", () => {
  it("spacing is the approved 4-point scale", () => {
    assert.deepEqual(Object.values(spacing), [0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64]);

    for (const value of Object.values(spacing)) {
      assert.equal(value % 4, 0);
    }
  });

  it("semantic layout spacing only uses scale values", () => {
    const scale = new Set<number>(Object.values(spacing));

    for (const [name, value] of Object.entries(layoutSpacing)) {
      assert.ok(scale.has(value), `${name}=${value} is off the scale`);
    }
  });

  it("keeps the approved radii and exposes shape roles", () => {
    assert.equal(radius.card, 26);
    assert.equal(radius.control, 13);
    assert.equal(shapeRoles.card, 26);
    assert.equal(shapeRoles.input, 13);
    assert.equal(shapeRoles.button, 13);
  });

  it("enforces the 48 x 48 target with 8 units between targets", () => {
    assert.equal(sizing.minTarget, 48);
    assert.equal(sizing.targetGap, 8);
    assert.ok(sizing.control.minHeight >= sizing.minTarget);
    assert.ok(sizing.icon.xl >= sizing.minTarget);
  });

  it("elevation levels grow monotonically and flat has no shadow", () => {
    const order = ["flat", "surface", "elevated", "floating", "overlay"] as const;

    assert.equal(elevation.flat.shadowOpacity, 0);
    assert.equal(elevation.flat.elevation, 0);

    for (let index = 1; index < order.length; index += 1) {
      assert.ok(elevation[order[index]].elevation > elevation[order[index - 1]].elevation, order[index]);
      assert.ok(elevation[order[index]].shadowRadius > elevation[order[index - 1]].shadowRadius, order[index]);
    }
  });

  it("window size classes follow Material 3 and reject nonsense", () => {
    assert.equal(windowSizeClass(320), "compact");
    assert.equal(windowSizeClass(599), "compact");
    assert.equal(windowSizeClass(600), "medium");
    assert.equal(windowSizeClass(839), "medium");
    assert.equal(windowSizeClass(840), "expanded");
    assert.equal(isNarrowWidth(359), true);
    assert.equal(isNarrowWidth(360), false);
    assert.equal(columnsFor("compact"), 1);
    assert.equal(columnsFor("medium"), 2);
    assert.throws(() => windowSizeClass(-1), RangeError);
    assert.throws(() => windowSizeClass(Number.NaN), RangeError);
  });
});

describe("motion and interaction states", () => {
  it("durations are ordered and reduced motion collapses them to zero", () => {
    assert.ok(motion.duration.short < motion.duration.standard);
    assert.ok(motion.duration.standard < motion.duration.extended);

    for (const token of ["short", "standard", "extended"] as const) {
      assert.equal(motionDuration(token, true), 0);
      assert.equal(motionDuration(token, false), motion.duration[token]);
    }
  });

  it("covers the nine interaction states, none depending on colour alone", () => {
    assert.deepEqual(Object.keys(interactionStates), [
      "default", "pressed", "focused", "selected", "disabled", "loading", "success", "warning", "error",
    ]);
    assert.ok(interactionStates.pressed.opacity < 1);
    assert.equal(interactionStates.error.icon, "alert");
    assert.equal(interactionStates.focused.borderWidth, 2);
  });

  it("shared motion and opacity values have one definition", () => {
    assert.equal(motion.pressFeedback.pressedOpacity, opacity.pressed);
    assert.equal(motion.pressFeedback.duration, motion.duration.short);
    assert.equal(motion.overlayTransition.duration, motion.duration.standard);
    assert.equal(interactionStates.pressed.opacity, opacity.pressed);
    assert.equal(opacity.pressed, 0.72, "approved value");

    const source = readFileSync(new URL("./tokens/motion.ts", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");

    assert.equal(source.split("120").length, 2, "120 ms is written once");
    assert.equal(source.split("200").length, 2, "200 ms is written once");
    assert.doesNotMatch(source, /0\.72/);
  });

  it("disabled uses colours only, so nothing can stack", () => {
    assert.equal(interactionStates.disabled.opacity, 1);
    assert.equal(interactionStates.disabled.color, semanticColors.action.disabled.foreground);
    assert.equal(interactionStates.disabled.backgroundColor, semanticColors.action.disabled.background);
    assert.ok(!("disabled" in opacity));
  });

  it("assembles one light theme from the tokens", () => {
    assert.equal(graphiteTheme.scheme, "light");
    assert.equal(graphiteTheme.colors, semanticColors);
    assert.equal(graphiteTheme.sizing.minTarget, 48);
  });
});

describe("icons", () => {
  const glyphs = JSON.parse(
    readFileSync(
      createRequire(import.meta.url).resolve("@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json"),
      "utf8",
    ),
  ) as Record<string, number>;

  it("uses one family and every name exists in the installed glyph map", () => {
    assert.equal(iconFamily, "Ionicons");

    for (const [name, [inactive, active]] of Object.entries(icons)) {
      assert.ok(inactive in glyphs, `${name}: ${inactive} is not an Ionicons glyph`);
      assert.ok(active in glyphs, `${name}: ${active} is not an Ionicons glyph`);
    }
  });

  it("covers every icon the standard names", () => {
    for (const required of [
      "home", "activity", "accounts", "planning", "insights", "add", "profile", "assistant", "menu", "settings",
      "notifications", "details", "more", "edit", "delete", "close", "back", "search", "filter", "calendar",
      "receipt", "visibilityOn", "visibilityOff",
    ]) {
      assert.ok(required in icons, required);
    }
  });

  it("navigation icons have a distinct active (filled) state", () => {
    for (const name of ["home", "activity", "accounts", "planning", "insights"] as const) {
      assert.notEqual(icons[name][0], icons[name][1], name);
    }
  });
});
