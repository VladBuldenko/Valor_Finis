export type BudgetFormValues = {
  name: string;
  limitAmount: string;
  startDate: string;
  endDate: string;
};

/**
 * Validates budget create form input.
 * Mirrors the client-side rules used for manual expense entry
 * (see expense-validation.ts), extended with an end-date-after-start-date
 * check matching the backend's own date range validation.
 * Returns an error message for the first invalid field, or null when valid.
 */
export function validateBudgetForm(
  values: BudgetFormValues,
): string | null {
  if (!values.name.trim()) {
    return "Name is required.";
  }

  const limitText = values.limitAmount.trim().replace(",", ".");

  // Three different problems, three different messages (D-02): nothing entered, an entry that
  // is not a number at all, and a number that is not a usable limit. The accepted values are
  // unchanged; only what is said about the refused ones differs.
  if (limitText === "") {
    return "Limit amount is required.";
  }

  const numericLimitAmount = Number(limitText);

  if (!Number.isFinite(numericLimitAmount)) {
    return "Limit amount must be a number, for example 400.00.";
  }

  if (numericLimitAmount <= 0) {
    return "Limit amount must be greater than zero.";
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.startDate)) {
    return "Start date must use YYYY-MM-DD format.";
  }

  const trimmedEndDate = values.endDate.trim();

  if (trimmedEndDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedEndDate)) {
      return "End date must use YYYY-MM-DD format.";
    }

    if (trimmedEndDate < values.startDate) {
      return "End date must be on or after the start date.";
    }
  }

  return null;
}
