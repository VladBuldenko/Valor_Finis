import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { FinancialRule } from "../financial-rules/financial-rule.types.ts";
import { goalPriorityLabel, rulesTargetingGoal } from "./goal-summary-view.ts";

describe("goalPriorityLabel", () => {
  it("shows the backend rank for a ranked, non-archived Goal", () => {
    assert.equal(goalPriorityLabel({ priority_rank: 1, status: "active" }), "Priority #1");
    assert.equal(goalPriorityLabel({ priority_rank: 3, status: "completed" }), "Priority #3");
  });

  it("shows nothing for an unranked or archived Goal", () => {
    assert.equal(goalPriorityLabel({ priority_rank: null, status: "active" }), null);
    assert.equal(goalPriorityLabel({ priority_rank: null, status: "archived" }), null);
    assert.equal(goalPriorityLabel({ priority_rank: 2, status: "archived" }), null);
  });
});

describe("rulesTargetingGoal", () => {
  const base = {
    user_id: "u",
    description: null,
    status: "enabled",
    version: 1,
    active_since: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    source_account_id: "a",
  };
  const allocation = (id: string, goalIds: string[]) =>
    ({
      ...base,
      id,
      name: id,
      rule_type: "INCOME_ALLOCATION",
      execution_mode: "AUTO",
      execution_order: 1,
      effective_from: null,
      policy: "PERCENT_OF_INCOME_WATERFALL",
      percent: "10.00",
      cap_at_target: true,
      allow_partial: true,
      income_sources: ["salary"],
      targets: goalIds.map((goal_id, position) => ({ id: `${id}-${position}`, goal_id, amount_or_cap: null, position })),
    }) as unknown as FinancialRule;
  const floor = { ...base, id: "floor", name: "floor", rule_type: "MINIMUM_UNALLOCATED_FLOOR", floor_amount: "100.00" } as unknown as FinancialRule;

  it("returns only income-allocation rules that name the Goal", () => {
    const rules = [allocation("r1", ["g1", "g2"]), allocation("r2", ["g2"]), floor];

    assert.deepEqual(rulesTargetingGoal(rules, "g1").map((rule) => rule.id), ["r1"]);
    assert.deepEqual(rulesTargetingGoal(rules, "g2").map((rule) => rule.id), ["r1", "r2"]);
    assert.deepEqual(rulesTargetingGoal(rules, "g3"), []);
  });
});
