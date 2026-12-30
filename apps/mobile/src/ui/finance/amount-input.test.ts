import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { analyzeAmount, type AmountState } from "./amount-input.ts";

const cases: readonly (readonly [string, AmountState, string | null])[] = [
  ["0", "valid", "0"],
  ["0.01", "valid", "0.01"],
  ["1", "valid", "1"],
  ["100", "valid", "100"],
  ["1000.50", "valid", "1000.50"],
  ["1000,50", "valid", "1000.50"],
  ["  12,5 ", "valid", "12.5"],
  ["", "empty", null],
  ["   ", "empty", null],
  ["12,", "incomplete", null],
  ["12.", "incomplete", null],
  ["1,000.50", "ambiguous", null],
  ["1.000,50", "ambiguous", null],
  ["1 000", "ambiguous", null],
  ["1'000.00", "ambiguous", null],
  ["1\u00A0000,00", "ambiguous", null],
  ["1,000", "ambiguous", null],
  ["1.000", "ambiguous", null],
  ["0.005", "too_many_decimals", null],
  ["12.3456", "too_many_decimals", null],
  ["9999999999.99", "valid", "9999999999.99"],
  ["99999999999", "too_long", null],
  ["abc", "invalid", null],
  ["-5", "invalid", null],
  ["1e3", "invalid", null],
  [".5", "invalid", null],
  ["NaN", "invalid", null],
  ["Infinity", "invalid", null],
  // 002A: the entries named in the review, and what a paste may bring along.
  ["0.00", "valid", "0.00"],
  ["1000", "valid", "1000"],
  ["12,,", "ambiguous", null],
  ["12.,5", "ambiguous", null],
  ["1.2.3", "ambiguous", null],
  ["1 000,50", "ambiguous", null],
  ["1\u202F000\u202F000.00", "ambiguous", null],
  ["0,000", "too_many_decimals", null],
  ["\n12.50\t", "valid", "12.50"],
  ["1000.50 €", "invalid", null],
  ["12 50", "invalid", null],
  [",", "invalid", null],
  ["+5", "invalid", null],
  ["-0.01", "invalid", null],
  ["12a", "invalid", null],
  ["0x10", "invalid", null],
  // Digits of other scripts are not silently converted.
  ["\u0661\u0662", "invalid", null],
  ["10000000000.00", "too_long", null],
];

describe("analyzeAmount", () => {
  for (const [text, state, canonical] of cases) {
    it(`reads ${JSON.stringify(text)} as ${state}`, () => {
      assert.deepEqual(analyzeAmount(text), { state, canonical });
    });
  }

  it("keeps the digits as typed, without number rounding", () => {
    // Number("9999999999.99") survives, but no digit may depend on that.
    assert.equal(analyzeAmount("0000000001.10").canonical, "0000000001.10");
  });
});
