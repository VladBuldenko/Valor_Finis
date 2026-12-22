// VF-GOALS-PLANNING-002C3: wiring of the Financial planning screen. Screens cannot be
// mounted by the unit runner, so the screen is checked from its source, and the cache
// behaviour is checked with a real QueryClient.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { QueryClient } from "@tanstack/react-query";

import { invalidateExpenseQueries } from "../expenses/expense-cache.ts";
import { invalidateFutureObligationQueries } from "../future-obligations/future-obligation-cache.ts";
import { invalidateReconciliationQueries } from "../future-obligations/future-obligation-link-cache.ts";
import { invalidateGoalHistoryQueries, invalidateGoalTransactionQueries } from "../goals/goal-cache.ts";
import { invalidateIncomeQueries } from "../income/income-cache.ts";
import { stripComments } from "../financial-rules/financial-rule-forbidden-copy.ts";

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");
const screen = stripComments(read("./planning-screen.tsx"));
const view = stripComments(read("./planning-view.ts"));
const service = stripComments(read("./planning.service.ts"));

const USER = "user-1";
const PLAN = ["goals", USER, "integrated-planning"];
const OTHER_USER_PLAN = ["goals", "user-2", "integrated-planning"];
const UPCOMING = ["future-obligations", USER, "upcoming"];

function seeded(): QueryClient {
  const client = new QueryClient();

  for (const key of [PLAN, OTHER_USER_PLAN, UPCOMING]) {
    client.setQueryData(key, {});
  }

  return client;
}

const planInvalidated = (client: QueryClient): boolean => client.getQueryState(PLAN)?.isInvalidated === true;

describe("the plan query", () => {
  it("reads only GET /api/v1/goals/integrated-planning", () => {
    assert.match(service, /apiRequest<IntegratedPlanning>\("\/api\/v1\/goals\/integrated-planning", \{ signal \}\)/);
    assert.doesNotMatch(service, /method:/);
  });

  it("is keyed under the user's Goals family so every Goal change refreshes it", () => {
    assert.match(screen, /queryKey: \["goals", session\?\.user\.id, INTEGRATED_PLANNING_KEY_SUFFIX\]/);
    assert.match(screen, /INTEGRATED_PLANNING_KEY_SUFFIX = "integrated-planning"/);
  });
});

describe("the screen", () => {
  it("has loading, error with Retry and pull-to-refresh through the shared pieces", () => {
    assert.match(screen, /<QueryBoundary query=\{query\} what="financial plan">/);
    assert.match(screen, /useScreenRefresh\(\(\) => \[refetcherOf\(query\)\]\)/);
    assert.match(screen, /<RefreshControl/);
  });

  it("has an empty state and the five sections", () => {
    assert.match(screen, /isPlanEmpty\(plan\)/);

    for (const title of ["Historical overview", "Monthly plan", "Goals", "Upcoming bills", "Limits of this plan"]) {
      assert.ok(screen.includes(`title="${title}"`), title);
    }
  });

  it("does no money arithmetic: no formulas in the screen or the view", () => {
    for (const source of [screen, view]) {
      assert.doesNotMatch(source, /parseFloat|Number\(\w*amount|\.toFixed|Decimal|reduce\(/i);
      assert.doesNotMatch(source, /\b\w*(total|amount|remainder|net_flow)\w*\s*[-+*/]\s*\w/);
    }
  });

  it("is reachable from the Goals screen", () => {
    assert.match(read("../goals/goals-screen.tsx"), /href="\/goals\/planning"/);
    assert.match(read("../../../app/(app)/goals/planning.tsx"), /export default PlanningScreen/);
  });
});

describe("cache invalidation refreshes the plan", () => {
  it("after an Income or Expense change (create, edit, delete)", async () => {
    for (const run of [
      (client: QueryClient) => invalidateIncomeQueries(client, USER, true),
      (client: QueryClient) => invalidateExpenseQueries(client, USER, true),
      (client: QueryClient) => invalidateGoalHistoryQueries(client, USER),
    ]) {
      const client = seeded();

      await run(client);

      assert.equal(planInvalidated(client), true);
    }
  });

  it("after a Goal or saving change (the Goals family prefix)", async () => {
    const client = seeded();

    await invalidateGoalTransactionQueries(client, USER, "g1", true);

    assert.equal(planInvalidated(client), true);
  });

  it("after a bill create, edit or archive", async () => {
    const client = seeded();

    await invalidateFutureObligationQueries(client, USER);

    assert.equal(planInvalidated(client), true);
    assert.equal(client.getQueryState(UPCOMING)?.isInvalidated, true);
  });

  it("after a link is created or removed", async () => {
    const client = seeded();

    await invalidateReconciliationQueries(client, USER);

    assert.equal(planInvalidated(client), true);
  });

  it("after a priority change", () => {
    const source = stripComments(read("../goals/goal-priorities-screen.tsx"));

    assert.match(source, /invalidateGoalHistoryQueries\(queryClient, userId\)/);
  });

  it("never touches another user's plan, or a signed-out session's", async () => {
    const client = seeded();

    await invalidateFutureObligationQueries(client, USER);
    await invalidateGoalHistoryQueries(client, USER);

    assert.equal(client.getQueryState(OTHER_USER_PLAN)?.isInvalidated, false);

    const signedOut = seeded();

    await invalidateReconciliationQueries(signedOut, undefined);

    assert.equal(planInvalidated(signedOut), false);
  });
});
