// R-03 and R-06: the demo widget's Retry, and one source of truth for the widget
// and the selectors above it. Time is mocked, so nothing here sleeps.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { goalVariants, periodDate, spendingPeriods, spendingVariants, type SpendingPeriod } from "../../gallery/fixtures.ts";
import { createGalleryText, type GalleryKey } from "../../gallery/i18n.ts";
import { openGallery, type Gallery } from "../../gallery/testing/driver.ts";
import { act, allText, disclosed, hosts, one, rn, testIds } from "./component-testing/render.ts";
import { formatMonthYear } from "./localization/format.ts";
import { supportedLocales, type Locale } from "./localization/locales.ts";
import { createTranslator } from "./localization/translate.ts";
import { scopeTestId, uiIds, uiScopes, type TestIdScope } from "./test-ids.ts";

const s = uiScopes.gallery;
const kinds = {
  goal: { section: "goalWidget", widget: s.goalWidget, selector: s.goalState, recovered: "normal", variants: goalVariants },
  spending: { section: "spendingWidget", widget: s.spendingWidget, selector: s.spendingState, recovered: "within", variants: spendingVariants },
} as const;
type Kind = keyof typeof kinds;
const other = (kind: Kind): Kind => (kind === "goal" ? "spending" : "goal");

const LONG_ENOUGH = 60_000;
const pass = (ms = LONG_ENOUGH) => act(async () => mock.timers.tick(ms));

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  rn()?.announcements.splice(0);
});

afterEach(() => mock.timers.reset());

// What the widget itself shows, read from its elements.
function widgetOf(gallery: Gallery, scope: TestIdScope, language: Locale = "en") {
  const { t } = createTranslator(language);
  const g = createGalleryText(language);
  const text = allText(gallery.renderer);
  const state = gallery.has(scopeTestId(scope, "error")) ? "error" : gallery.has(scopeTestId(scope, "loading")) ? "loading" : text.includes(t("widget.noData")) ? "empty" : "ready";
  const goal = [g("demo.apartment"), g("demo.longGoal")].some((title) => text.split("\n").includes(title));

  return { state, kind: (goal ? "goal" : "spending") as Kind };
}

// The selectors above the widget must describe the widget below them.
async function agree(gallery: Gallery, at: Kind, language: Locale = "en") {
  const g = createGalleryText(language);
  const { widget, selector } = kinds[at];
  const shown = widgetOf(gallery, widget, language);
  const variants: readonly string[] = kinds[shown.kind].variants;
  const names = variants.map((variant) => g(`state.${variant}` as GalleryKey));
  const selected = variants[names.indexOf(gallery.selected(selector))];

  assert.ok(selected, `"${gallery.selected(selector)}" is not a state of the ${shown.kind} widget`);
  assert.equal(["error", "loading", "empty"].includes(selected) ? selected : "ready", shown.state);

  // The list offers the states of the widget that is shown, and no others.
  await gallery.tap(scopeTestId(selector, "open"));
  const offered = hosts(gallery.renderer, "rn-Modal")[0].findAll((node) => String(node.type) === "rn-Pressable" && node.props.accessibilityState?.selected !== undefined);

  assert.equal(offered.length, names.length);
  await gallery.tap(scopeTestId(selector, "close"));

  const period = testIds(gallery.renderer).includes(scopeTestId(s.spendingPeriod, "open"));

  assert.equal(period, shown.kind === "spending", "the period selector belongs to spending");

  if (period) {
    const chosen = spendingPeriods.find((key) => g(`period.${key}`) === gallery.selected(s.spendingPeriod)) as SpendingPeriod;
    const subtitle = chosen === "thisWeek" ? g("period.thisWeek") : (formatMonthYear(periodDate[chosen], language) as string);

    assert.ok(allText(gallery.renderer).split("\n").some((line) => line.includes(" · ") && line.includes(subtitle)), subtitle);
  }

  const ids = testIds(gallery.renderer);

  assert.equal(new Set(ids).size, ids.length, "ids are unique on the screen");

  return { ...shown, selected };
}

for (const kind of ["goal", "spending"] as const) {
  const { section, widget, selector, recovered } = kinds[kind];
  const retryId = scopeTestId(widget, "retry");

  describe(`${kind} widget: Retry (R-03)`, () => {
    it("goes from Error through Loading to Ready and opens nothing", async () => {
      const gallery = await openGallery(section);

      await gallery.choose(selector, "error");
      await gallery.tap(retryId);
      assert.equal(gallery.openSheets(), 0);
      assert.deepEqual(await agree(gallery, kind), { state: "loading", kind, selected: "loading" });
      await pass();
      assert.equal(gallery.openSheets(), 0);
      assert.deepEqual(await agree(gallery, kind), { state: "ready", kind, selected: recovered });
      await gallery.close();
    });

    it("runs one operation for a double tap", async () => {
      const gallery = await openGallery(section);
      let started = 0;
      const timeout = globalThis.setTimeout;

      await gallery.choose(selector, "error");
      const retry = one(gallery.renderer, retryId).props.onPress as () => void;

      globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => { started += 1; return timeout(...args); }) as typeof setTimeout;
      await act(async () => { retry(); retry(); });
      await act(async () => retry());
      globalThis.setTimeout = timeout;
      assert.equal(started, 1);
      await pass();
      assert.equal((await agree(gallery, kind)).state, "ready");
      // The operation is over: failing and retrying again works.
      await gallery.choose(selector, "error");
      await gallery.tap(retryId);
      await pass();
      assert.equal((await agree(gallery, kind)).state, "ready");
      await gallery.close();
    });

    it("never overwrites a state that was chosen while it was loading", async () => {
      for (const choice of ["empty", "error", "large", "loading"]) {
        const gallery = await openGallery(section);

        await gallery.choose(selector, "error");
        await gallery.tap(retryId);
        await gallery.choose(selector, choice);
        await pass();
        assert.equal((await agree(gallery, kind)).selected, choice);
        await gallery.close();
      }
    });

    it("is dropped by changing the widget, which leaves neither of the two stuck", async () => {
      const gallery = await openGallery(section);

      await gallery.choose(selector, "error");
      await gallery.tap(retryId);
      await gallery.menu(widget, "change");
      assert.equal((await agree(gallery, kind)).kind, other(kind));
      await pass();
      assert.deepEqual(await agree(gallery, kind), { state: "ready", kind: other(kind), selected: kinds[other(kind)].recovered });
      await gallery.menu(widget, "change");
      assert.deepEqual(await agree(gallery, kind), { state: "error", kind, selected: "error" });
      await gallery.close();
    });

    it("leaves no timer behind after leaving the section, reset and unmount", async () => {
      const errors: unknown[][] = [];
      const original = console.error;

      console.error = (...args: unknown[]) => void errors.push(args);

      try {
        for (const leave of ["back", "reset", "close"] as const) {
          const gallery = await openGallery(section);

          await gallery.choose(selector, "error");
          await gallery.tap(retryId);
          await gallery[leave]();
          await pass();

          if (leave !== "close") {
            await gallery.go(section);
            assert.equal((await agree(gallery, kind)).state, "ready", leave);
            await gallery.close();
          }
        }
      } finally {
        console.error = original;
      }

      assert.deepEqual(errors.filter((args) => !String(args[0]).includes("react-test-renderer is deprecated")), []);
    });

    it("keeps language and privacy, before and after", async () => {
      for (const language of supportedLocales) {
        const gallery = await openGallery(section, { language, hidden: true });

        await gallery.choose(selector, "error");
        await gallery.tap(retryId);
        assert.equal((await agree(gallery, kind, language)).state, "loading");
        await pass();
        assert.equal((await agree(gallery, kind, language)).state, "ready");
        assert.match(disclosed(gallery.renderer), /••••/);
        await gallery.close();
      }
    });
  });

  describe(`${kind} widget: Change widget (R-06)`, () => {
    it("keeps the selectors and the widget in step from every state, there and back", async () => {
      for (const variant of kinds[kind].variants) {
        const gallery = await openGallery(section);

        await gallery.choose(selector, variant);
        await gallery.menu(widget, "change");
        assert.equal((await agree(gallery, kind)).kind, other(kind), variant);
        await gallery.menu(widget, "change");
        assert.deepEqual([(await agree(gallery, kind)).kind, (await agree(gallery, kind)).selected], [kind, variant]);
        await gallery.close();
      }
    });

    it("lets every state of the widget it changed to be chosen", async () => {
      const gallery = await openGallery(section);

      await gallery.menu(widget, "change");

      for (const variant of kinds[other(kind)].variants) {
        await gallery.choose(selector, variant);
        assert.deepEqual((({ kind: shown, selected }) => ({ shown, selected }))(await agree(gallery, kind)), { shown: other(kind), selected: variant });
      }

      await gallery.close();
    });

    it("shares hide, restore, fewer figures, privacy and language across the change", async () => {
      const gallery = await openGallery(section);
      const target = createGalleryText("de")(other(kind) === "goal" ? "demo.apartment" : "demo.groceries");

      await gallery.menu(widget, "change");
      await gallery.menu(widget, "customize");
      await gallery.language("de");
      await gallery.privacy();
      await gallery.menu(widget, "hide");
      assert.equal(gallery.has(scopeTestId(widget, "card")), false);
      const restore = scopeTestId(widget, "action");

      assert.ok(gallery.id(restore).props.accessibilityLabel.includes(target));
      await gallery.tap(restore);
      assert.equal((await agree(gallery, kind, "de")).kind, other(kind));
      assert.match(disclosed(gallery.renderer), /••••/);
      await gallery.privacy();
      assert.doesNotMatch(disclosed(gallery.renderer), /••••/);
      await gallery.reset();
      await gallery.go(section);
      assert.deepEqual((({ kind: shown, selected }) => ({ shown, selected }))(await agree(gallery, kind)), { shown: kind, selected: recovered });
      await gallery.close();
    });

    it("applies a menu entry once, even if it is tapped again while the menu slides away", async () => {
      const gallery = await openGallery(section);

      await gallery.tap(scopeTestId(widget, "more"));
      const entry = hosts(gallery.renderer, "rn-Pressable").find((node) => node.props.accessibilityLabel === gallery.g("widget.change"));

      assert.ok(entry);
      await act(async () => { entry.props.onPress(); entry.props.onPress(); });
      assert.equal((await agree(gallery, kind)).kind, other(kind));
      await gallery.close();
    });
  });
}

describe("period and details of the demo widget", () => {
  const { widget, selector } = kinds.spending;

  it("changes the period from the menu and from the selector alike, also after a change of widget", async () => {
    for (const start of ["goal", "spending"] as const) {
      const at = kinds[start];
      const gallery = await openGallery(at.section);

      if (start === "goal") await gallery.menu(at.widget, "change");
      await agree(gallery, start);
      await gallery.menu(at.widget, "period");
      await agree(gallery, start);
      assert.equal(gallery.selected(s.spendingPeriod), "Last month");
      await gallery.choose(s.spendingPeriod, "thisWeek");
      await agree(gallery, start);
      await gallery.close();
    }
  });

  it("finishes a retry with the period chosen while it was loading", async () => {
    const gallery = await openGallery("spendingWidget");

    await gallery.choose(selector, "error");
    await gallery.tap(scopeTestId(widget, "retry"));
    await gallery.choose(s.spendingPeriod, "lastMonth");
    await pass();
    assert.equal((await agree(gallery, "spending")).state, "ready");
    assert.match(disclosed(gallery.renderer), /462\.40/);
    await gallery.close();
  });

  it("shows figures in Details only when the widget shows them", async () => {
    for (const kind of ["goal", "spending"] as const) {
      const at = kinds[kind];
      const gallery = await openGallery(at.section);

      for (const state of ["error", "loading", "empty"]) {
        await gallery.choose(at.selector, state);
        await gallery.tap(scopeTestId(at.widget, "details"));
        assert.doesNotMatch(disclosed(gallery.renderer), /\d[.,]\d\d/, `${kind} ${state}`);
        await gallery.tap(scopeTestId(s.widgetDetails, "close"));
      }

      await gallery.choose(at.selector, at.recovered);
      await gallery.tap(scopeTestId(at.widget, "details"));
      assert.match(disclosed(gallery.renderer), /\d[.,]\d\d/);
      await gallery.close();
    }
  });

  it("sends focus back to the button that was used, and to Restore after hiding", async () => {
    const gallery = await openGallery("goalWidget");
    const back = async () => {
      rn().focused.splice(0);
      await act(async () => rn().dismissals.splice(0).forEach((run) => run()));
      await pass();

      return rn().focused.length;
    };

    rn().dismissals.splice(0);

    for (const [part, sheet] of [["details", s.widgetDetails], ["assistant", s.widgetAssistant], ["more", s.widgetMore]] as const) {
      await gallery.tap(scopeTestId(kinds.goal.widget, part));
      await gallery.tap(scopeTestId(sheet, "close"));
      assert.equal(await back(), 1, part);
    }

    await gallery.menu(kinds.goal.widget, "hide");
    assert.equal(await back(), 1, "restore");
    await gallery.close();
  });
});

describe("other pretend operations of the gallery", () => {
  it("a second, late start does not finish later by itself", async () => {
    const gallery = await openGallery("states");
    const retry = gallery.id(scopeTestId(s.error, "retry")).props.onPress as () => void;

    await act(async () => retry());
    await pass(600);
    await act(async () => retry());
    await pass(600);
    await gallery.tap(scopeTestId(s.error, "secondary"));
    await pass();
    assert.ok(gallery.has(scopeTestId(s.error, "retry")), "the error that was shown again stays");
    await gallery.close();
  });

  it("the dialog confirms once and keeps its words and its opener while it closes", async () => {
    const gallery = await openGallery("dialogs");

    await gallery.tap(uiIds.gallery.openDestructiveDialog);
    const confirm = gallery.id(scopeTestId(s.dialog, "confirm"));

    assert.equal(confirm.props.accessibilityLabel, gallery.g("overlay.delete"));
    await act(async () => { confirm.props.onPress(); confirm.props.onPress(); });
    // The demo of a dialog that is only given a promise: busy, and no way out.
    assert.deepEqual(gallery.id(scopeTestId(s.dialog, "confirm")).props.accessibilityState, { disabled: true, busy: true });
    await act(async () => gallery.id(scopeTestId(s.dialog, "cancel")).props.onPress());
    assert.equal(gallery.openSheets(), 1);
    rn().focused.splice(0);
    rn().dismissals.splice(0);
    await pass();
    assert.ok(allText(gallery.renderer).includes(gallery.g("overlay.confirmed", { count: 1 })));
    assert.equal(gallery.openSheets(), 0);
    await act(async () => rn().dismissals.splice(0).forEach((run) => run()));
    assert.equal(rn().focused.length, 1);
    await gallery.close();
  });

  // R-13, as the reviewer found it: the same dialog serves Save and Delete.
  it("a Save handler kept from a closed dialog does not confirm Delete", async () => {
    const gallery = await openGallery("dialogs");
    const confirmId = scopeTestId(s.dialog, "confirm");

    await gallery.tap(uiIds.gallery.openDialog);
    const save = gallery.id(confirmId).props as { accessibilityLabel: string; onPress: () => void };

    assert.equal(save.accessibilityLabel, gallery.g("overlay.confirm"));
    await gallery.tap(scopeTestId(s.dialog, "cancel"));
    await gallery.tap(uiIds.gallery.openDestructiveDialog);
    assert.equal(gallery.id(confirmId).props.accessibilityLabel, gallery.g("overlay.delete"));

    await act(async () => save.onPress());
    assert.deepEqual(gallery.id(confirmId).props.accessibilityState, { disabled: false, busy: false });
    await pass();
    assert.equal(gallery.openSheets(), 1);
    assert.ok(allText(gallery.renderer).includes(gallery.g("overlay.confirmed", { count: 0 })));

    // Delete itself still works, once.
    await gallery.tap(confirmId);
    await pass();
    assert.equal(gallery.openSheets(), 0);
    assert.ok(allText(gallery.renderer).includes(gallery.g("overlay.confirmed", { count: 1 })));
    await gallery.close();
  });
});
