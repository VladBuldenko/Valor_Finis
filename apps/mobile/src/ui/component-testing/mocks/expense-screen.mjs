// Stand-ins for the modules the Add Expense screen talks to. Nothing reaches a
// network: created payloads are recorded on globalThis.__expense.
const state = (globalThis.__expense ??= { created: [], uuid: 0, hold: null, fail: null });

export const useAuth = () => ({ session: { user: { id: "synthetic-user" } } });

export async function createExpense(input) {
  state.created.push(input);

  if (state.hold) await state.hold;
  if (state.fail) throw state.fail;

  return { id: "synthetic-expense", account_id: input.account_id ?? null };
}

export const getExpensesPage = async () => ({ items: [], total: 0, limit: 25, offset: 0 });
export const getCategories = async () => [{ id: "synthetic-category", name: "Groceries" }];
export const getAccounts = async () => [{ id: "synthetic-account", name: "Daily", currency: "EUR", status: "active" }];

export const Link = ({ children }) => children;
export const randomUUID = () => `00000000-0000-4000-8000-${String((state.uuid += 1)).padStart(12, "0")}`;
