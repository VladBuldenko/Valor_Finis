// R-01: with hidden amounts, no channel a component hands to the platform may
// depend on the amount. Instead of looking for number patterns, these tests
// render two different financial situations and require identical output.
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { createElement as h, type ReactElement } from "react";

import { registerComponentLoader } from "../component-testing/register.ts";
import { act, disclosed, fills, hosts, render, rn, type Renderer } from "../component-testing/render.ts";
import { presentMoney } from "../finance/money-presentation.ts";
import { presentProgress, type ProgressStatus } from "../finance/progress-presentation.ts";
import { goalWidgetView, spendingWidgetView, type SpendingStatus } from "../finance/widget-presentation.ts";
import { formattingRegions } from "../localization/regions.ts";
import { supportedLocales } from "../localization/locales.ts";
import { uiScopes } from "../test-ids.ts";

registerComponentLoader();

const { FinancialWidget, GraphiteProvider, MoneyText, ProgressBar, createGraphiteEnvironment } = await import("./index.ts");

const scope = uiScopes.gallery.goalWidget;
const percents: [string | null, ProgressStatus][] = [
  ["0.00", "normal"], ["1.00", "normal"], ["25.00", "normal"], ["50.00", "normal"], ["75.00", "warning"], ["99.00", "warning"], ["100.00", "warning"],
  ["125.00", "exceeded"], ["33.37", "normal"], ["0.01", "normal"], [null, "normal"], [null, "exceeded"],
];
// The words the 002 gallery used, which put the number into the name.
const nameWithValue = { en: "{p} percent", de: "{p} Prozent", uk: "{p} відсотків", ru: "{p} процентов" } as const;

type Settings = { language?: string; region?: string; hideAmounts?: boolean };
const inProvider = (element: ReactElement, settings: Settings) => h(GraphiteProvider, { ...settings, children: element });
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
// The whole native tree: every prop, style and text.
const tree = (renderer: Renderer) => plain(renderer.toJSON());

const bar = (percent: string | null, status: ProgressStatus, label: string, settings: Settings) => {
  const { translator, format } = createGraphiteEnvironment(settings.language, settings.region);

  // Built WITHOUT the hidden flag: a caller that forgot it must still be safe.
  return inProvider(h(ProgressBar, { label, progress: presentProgress({ percent, status }, translator, format) }), settings);
};

beforeEach(() => {
  rn()?.announcements.splice(0);
});

describe("ProgressBar while amounts are hidden (R-01)", () => {
  for (const language of supportedLocales) {
    it(`is the same for every percentage in ${language}, even when the caller put the number into the name`, async () => {
      const seen: unknown[] = [];

      for (const [percent, status] of percents) {
        const label = percent === null ? "—" : nameWithValue[language].replace("{p}", percent);
        const renderer = await render(bar(percent, status, label, { language, hideAmounts: true }));

        assert.doesNotMatch(disclosed(renderer), /\d/, `${percent}`);
        assert.deepEqual(fills(renderer), [], `${percent}`);
        seen.push(tree(renderer));
      }

      for (const other of seen) assert.deepEqual(other, seen[0]);
      assert.deepEqual(rn().announcements, []);
    });
  }

  it("still says that something is hidden, in the user's language", async () => {
    for (const language of supportedLocales) {
      const { t } = createGraphiteEnvironment(language);
      const [host] = hosts(await render(bar("25.00", "normal", "x", { language, hideAmounts: true })));

      assert.deepEqual(host.props.accessibilityValue, { text: t("finance.progressHidden") });
      assert.equal(host.props.accessibilityLabel, t("widget.progress"));
    }
  });

  it("hides the caller's name as well when only the presentation is hidden", async () => {
    const { translator } = createGraphiteEnvironment("en");
    const progress = presentProgress({ percent: "25.00", status: "normal", hidden: true }, translator);

    assert.doesNotMatch(disclosed(await render(inProvider(h(ProgressBar, { label: "25.00 percent", progress }), { hideAmounts: false }))), /\d/);
  });

  it("speaks the caller's hidden name when there is one", async () => {
    const { translator } = createGraphiteEnvironment("en");
    const props = { label: "Groceries, 25.00 percent", hiddenLabel: "Groceries", progress: presentProgress({ percent: "25.00", status: "normal" }, translator) };
    const [host] = hosts(await render(inProvider(h(ProgressBar, props), { hideAmounts: true })));

    assert.equal(host.props.accessibilityLabel, "Groceries");
  });

  it("follows the switch in both directions, repeatedly, and across language and region", async () => {
    const at = (settings: Settings) => bar("62.51", "normal", "62,51 Prozent", settings);
    const renderer = await render(at({ hideAmounts: false }));

    for (let round = 0; round < 3; round += 1) {
      await act(async () => renderer.update(at({ hideAmounts: false })));
      assert.match(disclosed(renderer), /62\.51%/);
      assert.deepEqual(fills(renderer), ["62.51%"]);

      for (const language of supportedLocales) {
        for (const region of formattingRegions) {
          await act(async () => renderer.update(at({ language, region, hideAmounts: true })));
          assert.doesNotMatch(disclosed(renderer), /\d/, `${language} ${region}`);
          assert.deepEqual(fills(renderer), []);
        }
      }
    }
  });
});

describe("MoneyText while amounts are hidden (R-01)", () => {
  it("is the same for every amount, currency and tone", async () => {
    const { translator, format } = createGraphiteEnvironment("de");
    const seen: unknown[] = [];

    for (const [amount, currency] of [["31415.92", "EUR"], ["-0.01", "CHF"], ["0.00", "USD"], [null, "EUR"], ["broken", "EUR"]] as const) {
      for (const tone of ["neutral", "exceeded", "savings"] as const) {
        const money = presentMoney({ amount, currency }, translator, format);

        seen.push(tree(await render(inProvider(h(MoneyText, { money, tone }), { language: "de", hideAmounts: true }))));
      }
    }

    for (const other of seen) assert.deepEqual(other, seen[0]);
  });
});

describe("FinancialWidget while amounts are hidden (R-01)", () => {
  const { translator, format } = createGraphiteEnvironment("en");
  const widget = (view: ReturnType<typeof goalWidgetView>) =>
    inProvider(h(FinancialWidget, { title: "Synthetic", icon: "goal", view, testIDScope: scope, onOpenDetails: () => {} }), { hideAmounts: true });

  it("does not depend on a goal's figures or on whether it is reached", async () => {
    const goals = [
      { saved: "31415.92", target: "80000.00", remaining: "48584.08", percent: "39.26", reached: false },
      { saved: "80000.00", target: "80000.00", remaining: "0.00", percent: "100.00", reached: true },
      { saved: "0.00", target: null, remaining: null, percent: null, reached: false },
    ];
    const seen: unknown[] = [];

    for (const goal of goals) seen.push(tree(await render(widget(goalWidgetView({ currency: "EUR", monthlyContribution: "77.70", ...goal }, { translator, format })))));
    for (const other of seen) assert.deepEqual(other, seen[0]);
  });

  it("does not depend on a budget's figures or status", async () => {
    const seen: unknown[] = [];

    for (const [spent, percent, status] of [["31.41", "6.28", "within"], ["450.00", "90.00", "warning"], ["500.00", "100.00", "used"], ["625.00", "125.00", "exceeded"]] as [string, string, SpendingStatus][]) {
      seen.push(tree(await render(widget(spendingWidgetView({ currency: "EUR", spent, budget: "500.00", remaining: "0.00", percent, status }, { translator, format })))));
    }

    for (const other of seen) assert.deepEqual(other, seen[0]);
  });

  it("keeps several instances independent of one another", async () => {
    const figures = { currency: "EUR", target: "80000.00", remaining: "1.00" };
    const view = (percent: string) => goalWidgetView({ ...figures, saved: "31415.92", percent }, { translator, format });
    const shown = h(FinancialWidget, { title: "Shown", icon: "goal", view: view("39.26"), testIDScope: uiScopes.gallery.spendingWidget });
    const renderer = await render(h("x", null, widget(view("62.51")), shown));

    assert.match(disclosed(renderer), /39\.26%/);
    assert.doesNotMatch(disclosed(renderer), /62\.51/);
  });
});
