// Public automation contract. IDs survive copy, locale and layout changes.
export const uiIds = {
  home: {
    screen: "vf.home.screen",
    overview: "vf.home.overview",
    accounts: "vf.home.accounts",
    income: "vf.home.income",
    transfers: "vf.home.transfers",
    expenses: "vf.home.expenses",
    analytics: "vf.home.analytics",
    budgets: "vf.home.budgets",
    categories: "vf.home.categories",
    goals: "vf.home.goals",
    inbox: "vf.home.inbox",
    rules: "vf.home.rules",
    scanReceipt: "vf.home.scan_receipt",
    signOut: "vf.home.sign_out"
  },
  expense: {
    screen: "vf.expense.screen",
    title: "vf.expense.title",
    amount: "vf.expense.amount",
    currency: "vf.expense.currency",
    expenseDate: "vf.expense.expense_date",
    description: "vf.expense.description",
    category: "vf.expense.category",
    submit: "vf.expense.submit",
    categoryClose: "vf.expense.category_close",
    categoryClear: "vf.expense.category_clear",
    account: "vf.expense.account"
  }
} as const;
