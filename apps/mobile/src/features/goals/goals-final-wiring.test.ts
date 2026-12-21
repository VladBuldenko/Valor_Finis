// VF-GOALS-FINAL: the Goal screens cannot be mounted by the Node runner, so these
// structural checks keep the gaps closed in the audit from reopening. Behaviour of the
// pure helpers is tested in goal-summary-view.test.ts, goal-validation (below) and
// financial-rule-invalidation.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { stripComments } from "../financial-rules/financial-rule-forbidden-copy.ts";
import { validateGoalForm } from "./goal-validation.ts";

const code = (file: string) => stripComments(readFileSync(`src/features/goals/${file}`, "utf8"));

describe("goal currency on create", () => {
  it("accepts three letters in any case and rejects anything else", () => {
    const base = { name: "Trip", targetAmount: "100.00", targetDate: "" };

    assert.equal(validateGoalForm({ ...base, currency: "EUR" }), null);
    assert.equal(validateGoalForm({ ...base, currency: " usd " }), null);
    assert.equal(validateGoalForm({ ...base, currency: "EU" }), "Currency must be exactly 3 letters.");
    assert.equal(validateGoalForm({ ...base, currency: "E1R" }), "Currency must be exactly 3 letters.");
    assert.equal(validateGoalForm({ ...base, currency: "" }), "Currency must be exactly 3 letters.");
    assert.equal(validateGoalForm(base), null, "callers that send no currency keep working");
  });

  it("the create screen validates and sends the chosen currency, upper case", () => {
    const source = code("goal-create-screen.tsx");

    assert.match(source, /validateGoalForm\(\{[^}]*currency,/s);
    assert.match(source, /currency: currency\.trim\(\)\.toUpperCase\(\)/);
  });

  it("the edit screen still never sends a currency", () => {
    assert.doesNotMatch(code("goal-edit-screen.tsx"), /changedFields\.currency/);
  });
});

describe("priority, progress and rules on the Goal screens", () => {
  it("the list and the detail show the backend priority rank", () => {
    assert.match(code("goals-screen.tsx"), /goalPriorityLabel\(goal\)/);
    assert.match(code("goal-detail-screen.tsx"), /goalPriorityLabel\(goal\)/);
  });

  it("the detail shows remaining and progress from Goal Progress analytics, not from a local sum", () => {
    const source = code("goal-detail-screen.tsx");

    assert.match(source, /\["analytics", "goal-progress", session\?\.user\.id\]/);
    assert.match(source, /goalProgress\.remaining_amount/);
    assert.match(source, /goalProgress\.progress_percent/);
    assert.doesNotMatch(source, /parseFloat|Number\(/);
  });

  it("the detail lists the rules that target the Goal and refreshes them with the rule list key", () => {
    assert.match(code("goal-detail-screen.tsx"), /<GoalRulesSection goalId=\{goal\.id\}/);
    assert.match(code("goal-rules-section.tsx"), /financialRuleKeys\.ruleList\(userId\)/);
    assert.match(code("goal-rules-section.tsx"), /rulesTargetingGoal\(/);
  });

  it("releasing from a reservation is named as a release", () => {
    assert.match(code("goal-detail-screen.tsx"), /"Release reservation"/);
  });
});

describe("saving a new priority order", () => {
  it("refreshes the rule list and previews once the backend has saved the order", () => {
    const source = code("goal-priorities-screen.tsx");

    assert.match(source, /type: "goal_priorities_changed"/);
    assert.match(source, /outcome\.kind === "saved"[\s\S]*?applyRuleInvalidation/);
  });

  it("numbers the rows by their position in the order being edited", () => {
    assert.match(code("goal-priorities-screen.tsx"), /\$\{index \+ 1\}\. \$\{goal\.name\}/);
  });
});
