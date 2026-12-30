import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createTranslator } from "../localization/translate.ts";
import { HIDDEN_VALUE } from "./money-presentation.ts";
import { goalWidgetView, spendingWidgetView, type SpendingStatus } from "./widget-presentation.ts";

const translator = createTranslator("en");
const goal = { currency: "EUR", saved: "24500.00", target: "80000.00", remaining: "55500.00", monthlyContribution: "1200.00", percent: "30.62" };
const spending = { currency: "EUR", spent: "620.00", budget: "500.00", remaining: "0.00", percent: "124.00", status: "exceeded" as SpendingStatus };
const figures = (view: ReturnType<typeof goalWidgetView>) => [view.primary, view.comparison, ...view.secondary];

describe("goalWidgetView", () => {
  it("shows the backend's values and computes none", () => {
    // Deliberately inconsistent input: a computed value would show up as a difference.
    const view = goalWidgetView({ ...goal, remaining: "1.00", percent: "99.99" }, { translator });

    assert.equal(view.secondary[0].value.text.replace(/\s/g, " "), "1.00 EUR");
    assert.equal(view.progress.text, "99.99%");
    assert.equal(view.status, undefined);
  });

  it("marks a goal reached only when the caller says so", () => {
    assert.equal(goalWidgetView({ ...goal, saved: "80000.00" }, { translator }).status, undefined);
    assert.equal(goalWidgetView({ ...goal, reached: true }, { translator }).status?.tone, "positive");
  });

  it("never shows a missing value as zero", () => {
    const view = goalWidgetView({ ...goal, target: null, remaining: undefined, monthlyContribution: undefined, percent: null }, { translator });

    assert.equal(view.comparison.value.kind, "missing");
    assert.equal(view.secondary.length, 1);
    assert.doesNotMatch(`${view.comparison.value.text}${view.secondary[0].value.text}${view.progress.text}`, /0/);
  });

  it("leaves no digit or verdict anywhere when hidden", () => {
    const view = goalWidgetView({ ...goal, reached: true }, { translator, hidden: true });

    for (const figure of figures(view)) assert.equal(figure.value.text, HIDDEN_VALUE);
    assert.doesNotMatch(JSON.stringify(view), /\d/);
    assert.equal(view.status, undefined);
    assert.equal(view.progress.fillRatio, null);
  });
});

describe("spendingWidgetView", () => {
  it("keeps a percentage above 100 and names the exceeded limit", () => {
    const view = spendingWidgetView(spending, { translator });

    assert.equal(view.progress.text, "124.00%");
    assert.equal(view.status?.tone, "negative");
    assert.equal(view.progress.statusLabel, view.status?.label);
  });

  it("derives the status from the caller's verdict, not from the amounts", () => {
    const tone = (status: SpendingStatus) => spendingWidgetView({ ...spending, status }, { translator }).status?.tone;

    assert.equal(tone("within"), undefined);
    assert.equal(tone("warning"), undefined);
    assert.equal(tone("used"), "warning");
    assert.equal(tone("exceeded"), "negative");
  });

  it("leaves no digit or verdict anywhere when hidden", () => {
    const view = spendingWidgetView(spending, { translator, hidden: true });

    assert.doesNotMatch(JSON.stringify(view), /\d|exceeded|over/i);
  });
});
