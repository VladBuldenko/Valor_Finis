// D-03 and D-04 at the screen level: the screens must use the state-aware helpers, because
// they cannot be mounted by the Node runner. (The wording itself is tested in
// financial-rule-presentation.test.ts.)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { stripComments } from "./financial-rule-forbidden-copy.ts";

const code = (path: string) => stripComments(readFileSync(path, "utf8"));

describe("D-03: proposal detail expiry line", () => {
  const source = code("src/features/financial-rules/proposal-detail-screen.tsx");

  it("takes its wording from the proposal's state and the clock, not from a two-way status test", () => {
    assert.match(source, /proposalExpiryLabel\(proposal\.status, proposal\.expires_at, now\)/);
    assert.doesNotMatch(source, /"Expiry was"/);
    assert.doesNotMatch(source, /"Expires" : /);
  });

  it("hides the line when the expiry is unreadable", () => {
    assert.match(source, /expiryLabel \? \(/);
  });
});

describe("D-04: alert headings", () => {
  for (const file of ["inbox-screen.tsx", "alerts-screen.tsx"]) {
    it(`${file} picks the heading by rule type and level`, () => {
      const source = code(`src/features/financial-rules/${file}`);

      assert.match(source, /alertHeadingInfo\(alert\)/);
      assert.doesNotMatch(source, /alertLevelInfo\(/);
    });
  }
});
