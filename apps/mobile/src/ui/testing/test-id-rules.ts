// Rules for stable automation identifiers (testID). Pure, dependency-free and
// registry-free: it says what a WELL-FORMED identifier looks like. Which
// identifiers EXIST, and how one is built, is decided only by ../test-ids.ts.
//
// Static:   vf.<area>.<feature>.<element>                 (2..5 snake_case segments)
// Dynamic:  <registered item base>.<instance key>         (key from createInstanceKeys)
//
// Native target: testID is exposed as accessibilityIdentifier on iOS and as the
// resource-id/tag on Android. It is not a localized, user-facing label.
//
// DIAGNOSTICS NEVER CONTAIN THE REJECTED VALUE. A rejected string is by definition
// unexpected and may be a name, an address, an amount or a token, so errors carry a
// rule code only. Keep it that way in every new helper.

export const TEST_ID_STATIC = /^vf(\.[a-z][a-z0-9]*(_[a-z0-9]+)*){2,5}$/;
export const INSTANCE_KEY = /^k[0-9a-z]{8,14}$/;

declare const instanceKeyBrand: unique symbol;
// Only createInstanceKeys() produces this type.
export type InstanceKey = string & { readonly [instanceKeyBrand]: true };

export type TestIdRule =
  | "format"
  | "email_like"
  | "uuid"
  | "long_digits"
  | "token_like"
  | "currency_segment"
  | "numeric_segment"
  | "number_suffix"
  | "non_ascii"
  | "unregistered_scope"
  | "unregistered_base"
  | "unregistered_prefix"
  | "unknown_part"
  | "invalid_instance_key";

const RULE_MESSAGES: Record<TestIdRule, string> = {
  format: "must match vf.<area>.<feature>.<element> in lowercase snake_case with 2-5 segments",
  email_like: "contains '@' (email-like)",
  uuid: "contains a UUID (raw database id)",
  long_digits: "contains a run of 4+ digits (amount, account or database number)",
  token_like: "looks like a token or secret",
  currency_segment: "contains a currency code segment (financial data)",
  numeric_segment: "has a numeric-only segment (index)",
  number_suffix: "has a segment ending in a multi-digit number (amount or index)",
  non_ascii: "contains non-ASCII text (a translated string?)",
  unregistered_scope: "scope is not registered in uiScopes",
  unregistered_base: "base is not registered in uiItemBases",
  unregistered_prefix: "prefix is not registered in uiPickerPrefixes",
  unknown_part: "unknown component part",
  invalid_instance_key: "instance key must come from createInstanceKeys().keyFor()",
};

export class TestIdError extends RangeError {
  readonly rule: TestIdRule;

  constructor(rule: TestIdRule) {
    super(`invalid test id [${rule}]: ${RULE_MESSAGES[rule]}`);
    this.name = "TestIdError";
    this.rule = rule;
  }
}

// Patterns that catch OBVIOUS data. A pattern cannot recognise every personal name
// or translated word in ASCII; registry membership plus human review covers that.
const CHECKS: readonly (readonly [TestIdRule, (id: string) => boolean])[] = [
  ["format", (id) => !TEST_ID_STATIC.test(id)],
  ["email_like", (id) => id.includes("@")],
  ["uuid", (id) => /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(id)],
  ["long_digits", (id) => /\d{4,}/.test(id)],
  ["token_like", (id) => /(eyj[a-z0-9_-]{6,}|sk_[a-z0-9]{6,}|bearer)/i.test(id)],
  ["currency_segment", (id) => /(^|\.)(eur|usd|uah|rub|gbp|chf|pln)(\.|$)/.test(id)],
  ["numeric_segment", (id) => id.split(".").slice(1).some((segment) => /^\d+$/.test(segment))],
  ["number_suffix", (id) => /_\d{2,}(\.|$)/.test(id)],
  ["non_ascii", (id) => /[^\x00-\x7F]/.test(id)],
];

// Broken rules of a static identifier (empty list = well formed).
export function staticIdRules(id: string): TestIdRule[] {
  return CHECKS.filter(([, broken]) => broken(id)).map(([rule]) => rule);
}

// The same, as safe human-readable reasons.
export function staticIdProblems(id: string): string[] {
  return staticIdRules(id).map((rule) => RULE_MESSAGES[rule]);
}

export type DuplicatePosition = { readonly first: number; readonly second: number };

// Duplicate identifiers in a list, reported as POSITIONS so no value is echoed.
export function findDuplicateIds(ids: readonly string[]): DuplicatePosition[] {
  const firstSeen = new Map<string, number>();
  const duplicates: DuplicatePosition[] = [];

  ids.forEach((id, index) => {
    const first = firstSeen.get(id);

    if (first === undefined) {
      firstSeen.set(id, index);
    } else {
      duplicates.push({ first, second: index });
    }
  });

  return duplicates;
}
