import { validateGoalDecimalAmount } from "./goal-amount-validation.ts";

export type GoalFormValues = {
  name: string;
  targetAmount: string;
  targetDate: string;
  // Optional so callers that never choose a currency keep working; when present it must be
  // a three-letter code, like an Account's (the backend normalizes it to upper case).
  currency?: string;
};

/**
 * Validates goal create form input.
 * Mirrors the client-side rules used for budget creation (see
 * budget-validation.ts): first-error-wins, returns null when valid. The
 * 150-character cap on name matches the backend's GoalCreate.name
 * max_length; target date is optional but must be YYYY-MM-DD when present.
 * target_amount validation is shared with Edit Goal and Goal transactions
 * (goal-amount-validation.ts) -- string-based only, never Number/parseFloat.
 */
export function validateGoalForm(values: GoalFormValues): string | null {
  const trimmedName = values.name.trim();

  if (!trimmedName) {
    return "Name is required.";
  }

  if (trimmedName.length > 150) {
    return "Name must be 150 characters or fewer.";
  }

  const targetAmountError = validateGoalDecimalAmount(
    values.targetAmount,
    "Target amount",
  );

  if (targetAmountError) {
    return targetAmountError;
  }

  if (values.currency !== undefined && !/^[A-Za-z]{3}$/.test(values.currency.trim())) {
    return "Currency must be exactly 3 letters.";
  }

  const trimmedTargetDate = values.targetDate.trim();

  if (trimmedTargetDate && !/^\d{4}-\d{2}-\d{2}$/.test(trimmedTargetDate)) {
    return "Target date must use YYYY-MM-DD format.";
  }

  return null;
}
