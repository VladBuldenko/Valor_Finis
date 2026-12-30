// Describes what the user has typed into an amount field. It never rewrites the
// text, never parses it into a Number and never changes a validation rule: the
// screen's own validator still decides what is accepted. The limits mirror the
// backend column NUMERIC(12,2): at most 10 integer and 2 decimal digits.
export type AmountState = "empty" | "incomplete" | "valid" | "invalid" | "ambiguous" | "too_many_decimals" | "too_long";

export type AmountAnalysis = {
  readonly state: AmountState;
  // "1000.50" for a valid entry (comma read as the decimal point), otherwise null.
  readonly canonical: string | null;
};

const MAX_INTEGER_DIGITS = 10;
const MAX_DECIMAL_DIGITS = 2;

const result = (state: AmountState, canonical: string | null = null): AmountAnalysis => ({ state, canonical });

export function analyzeAmount(text: string): AmountAnalysis {
  const value = text.trim();

  if (value === "") {
    return result("empty");
  }

  // Grouping ("1,000.50", "1.000,50", "1 000") or a repeated separator: which
  // character is the decimal point is a guess, so none is made.
  const separators = value.match(/[.,]/g)?.length ?? 0;

  if (separators > 1 || /^\d+([ '\u00A0\u202F]\d{3})+([.,]\d*)?$/.test(value)) {
    return result("ambiguous");
  }

  const match = /^(\d+)(?:([.,])(\d*))?$/.exec(value);

  if (!match) {
    return result("invalid");
  }

  const [, integer, separator, decimals = ""] = match;

  if (separator && decimals === "") {
    return result("incomplete");
  }

  if (decimals.length > MAX_DECIMAL_DIGITS) {
    // "1,000" may well mean one thousand: say ambiguous rather than "too precise".
    return result(decimals.length === 3 && integer !== "0" ? "ambiguous" : "too_many_decimals");
  }

  if (integer.replace(/^0+(?=\d)/, "").length > MAX_INTEGER_DIGITS) {
    return result("too_long");
  }

  return result("valid", decimals ? `${integer}.${decimals}` : integer);
}
