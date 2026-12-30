// R-01 in the gallery: hide the amounts, walk through every section and state,
// and look for the synthetic figures in every channel, in every notation.
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { goals, periodDate, spendingInput, spendingPeriods, spendingVariants, goalVariants } from "../../gallery/fixtures.ts";
import { openGallery, type Gallery, type Section } from "../../gallery/testing/driver.ts";
import { disclosed, fills, rn, testIds } from "./component-testing/render.ts";
import { formatMonthYear } from "./localization/format.ts";
import { formattingRegions } from "./localization/regions.ts";
import { supportedLocales, type Locale } from "./localization/locales.ts";
import { scopeTestId, uiScopes } from "./test-ids.ts";

const sections: Section[] = [
  "overview", "typography", "colors", "icons", "buttons", "textFields", "amountFields", "selectFields", "cards", "goalWidget", "spendingWidget",
  "progress", "states", "sheets", "dialogs", "localization", "accessibility", "privacy", "responsive",
];

const figures = new Set<string>(["24500.00", "124.00", "124.50", "1234567.89", "1250.00", "155.00", "0.00", "1.00", "25.00", "50.00", "75.00", "99.00", "100.00", "125.00", "30.62"]);

for (const variant of goalVariants) Object.values(goals[variant]).forEach((value) => typeof value === "string" && /\d/.test(value) && figures.add(value));
for (const variant of spendingVariants) {
  for (const period of spendingPeriods) Object.values(spendingInput(variant, period)).forEach((value) => typeof value === "string" && /\d/.test(value) && figures.add(value));
}

// Grouping and decimal marks are dropped on both sides, so 24500.00, "24.500,00"
// and "24 500,00" are one figure: 2450000.
const normal = (text: string) => text.replace(/(\d)[ \u00A0\u202F.,'’](?=\d)/g, "$1");
const wanted = [...figures].map(normal);

// Figures that the section shows on purpose and that are nobody's money.
const samples: Partial<Record<Section, RegExp>> = {
  // Contrast ratios and the design's own numbers.
  colors: /.*/s,
  // Buttons that fill the amount field; the field shows what is typed.
  amountFields: /.*/s,
  // "Text size: 1.00×"
  accessibility: /\d\.\d\d\s*×?/g,
};

function leaks(gallery: Gallery, section: Section): string[] {
  const text = samples[section] ? disclosed(gallery.renderer).replace(samples[section], "") : disclosed(gallery.renderer);
  const numbers = new Set(normal(text).match(/\d+/g) ?? []);

  return wanted.filter((figure) => numbers.has(figure));
}

beforeEach(() => {
  rn()?.announcements.splice(0);
});

describe("gallery with hidden amounts (R-01)", () => {
  it("has a check that finds the figures while they are visible", async () => {
    const found: Partial<Record<Section, number>> = {};

    for (const section of ["goalWidget", "spendingWidget", "progress", "privacy", "localization", "typography", "responsive"] as Section[]) {
      const gallery = await openGallery(section);

      found[section] = leaks(gallery, section).length;
      assert.ok(leaks(gallery, section).length > 0, section);
      await gallery.close();
    }

    assert.ok((found.progress ?? 0) >= 9);
  });

  for (const language of supportedLocales) {
    it(`shows none of them in any section in ${language}`, async () => {
      for (const section of sections) {
        const gallery = await openGallery(section, { language, hidden: true });

        assert.deepEqual(leaks(gallery, section), [], section);
        assert.deepEqual(fills(gallery.renderer), [], section);
        await gallery.close();
      }

      assert.deepEqual(leaksIn(rn().announcements), []);
    });
  }

  it("Progress & statuses says no digit at all, and the same test ids as before", async () => {
    for (const language of supportedLocales) {
      const gallery = await openGallery("progress", { language });
      const ids = testIds(gallery.renderer);

      assert.match(disclosed(gallery.renderer), /125[.,]00/);
      await gallery.privacy();
      assert.doesNotMatch(disclosed(gallery.renderer), /\d/, language);
      assert.deepEqual(testIds(gallery.renderer), ids);
      await gallery.close();
    }
  });

  it("follows the switch repeatedly, through a language and a region change and into other sections", async () => {
    const gallery = await openGallery("progress");

    for (let round = 0; round < 3; round += 1) {
      await gallery.privacy();
      assert.doesNotMatch(disclosed(gallery.renderer), /\d/);
      await gallery.privacy();
      assert.match(disclosed(gallery.renderer), /125\.00%/);
    }

    await gallery.privacy();

    for (const language of ["de", "uk", "ru", "en"] as Locale[]) {
      await gallery.language(language);
      assert.doesNotMatch(disclosed(gallery.renderer), /\d/, language);
    }

    await gallery.back();
    await gallery.go("localization");

    for (const region of formattingRegions) {
      await gallery.choose(uiScopes.gallery.region, region);
      assert.deepEqual(leaks(gallery, "localization"), [], region);
    }

    await gallery.back();
    await gallery.go("progress");
    assert.doesNotMatch(disclosed(gallery.renderer), /\d/);
    await gallery.close();
  });

  it("shows amounts again after a reset, because privacy is a session switch of the gallery", async () => {
    const gallery = await openGallery("progress", { hidden: true });

    await gallery.reset();
    await gallery.go("progress");
    assert.match(disclosed(gallery.renderer), /125\.00%/);
    await gallery.close();
  });

  it("leaks nothing from any widget state, or from Details, AI and More", async () => {
    for (const [section, widget, selector, variants] of [
      ["goalWidget", uiScopes.gallery.goalWidget, uiScopes.gallery.goalState, goalVariants],
      ["spendingWidget", uiScopes.gallery.spendingWidget, uiScopes.gallery.spendingState, spendingVariants],
    ] as const) {
      const gallery = await openGallery(section, { hidden: true });

      for (const variant of variants) {
        await gallery.choose(selector, variant);
        assert.deepEqual(leaks(gallery, section), [], variant);

        for (const [part, sheet] of [["details", uiScopes.gallery.widgetDetails], ["assistant", uiScopes.gallery.widgetAssistant], ["more", uiScopes.gallery.widgetMore]] as const) {
          await gallery.tap(scopeTestId(widget, part));
          assert.equal(gallery.openSheets(), 1);
          assert.deepEqual(leaks(gallery, section), [], `${variant} ${part}`);
          assert.deepEqual(fills(gallery.renderer), []);
          await gallery.tap(scopeTestId(sheet, "close"));
        }
      }

      await gallery.close();
    }
  });

  it("says that the status badges are examples", async () => {
    const gallery = await openGallery("progress", { hidden: true });

    assert.ok(disclosed(gallery.renderer).includes(gallery.g("progress.badgeExamples" as never)));
    await gallery.close();
  });

  it("keeps the period, which is not an amount", async () => {
    const gallery = await openGallery("spendingWidget", { hidden: true });

    assert.ok(disclosed(gallery.renderer).includes(formatMonthYear(periodDate.thisMonth, "en") as string));
    await gallery.close();
  });
});

function leaksIn(texts: readonly string[]): string[] {
  const numbers = new Set(normal(texts.join("\n")).match(/\d+/g) ?? []);

  return wanted.filter((figure) => numbers.has(figure));
}
