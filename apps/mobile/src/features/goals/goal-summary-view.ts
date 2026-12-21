// Pure presentation helpers for the Goal screens (VF-GOALS-FINAL). Nothing here
// calculates money: priority and progress come from the backend, and a rule's
// link to a Goal is read from the rule's own targets.
import type { FinancialRule, IncomeAllocationRule } from "../financial-rules/financial-rule.types.ts";
import type { Goal } from "./goal.types.ts";

// "Priority #1" is the backend's priority_rank (1 = highest). It is null for
// archived Goals and for non-archived Goals the backend has not ranked yet, and
// then no line is shown: a rank is never invented or guessed.
export function goalPriorityLabel(goal: Pick<Goal, "priority_rank" | "status">): string | null {
  if (goal.status === "archived" || goal.priority_rank === null) {
    return null;
  }

  return `Priority #${goal.priority_rank}`;
}

// The income-allocation rules that name this Goal as a target. Other rule types
// (floor, overcommitment, budget alerts) do not point at a Goal.
export function rulesTargetingGoal(rules: readonly FinancialRule[], goalId: string): IncomeAllocationRule[] {
  return rules.filter(
    (rule): rule is IncomeAllocationRule =>
      rule.rule_type === "INCOME_ALLOCATION" && rule.targets.some((target) => target.goal_id === goalId),
  );
}
