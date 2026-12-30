// English is the SOURCE catalog: its keys define every MessageKey, and its
// {placeholders} define the typed parameters. {name} is replaced verbatim; amounts,
// dates and percentages are formatted by localization/format.ts BEFORE they are
// passed in, so a sentence is never assembled from translated fragments.
export const en = {
  // Widgets (Home) - the first-pass labels from PR #148 keep their meaning.
  "widget.details": "Details",
  "widget.assistant": "AI chat",
  "widget.more": "More actions",
  "widget.saved": "Saved",
  "widget.spent": "Spent",
  "widget.remaining": "Remaining",
  "widget.overBudget": "Over budget",
  "widget.availableMoney": "Available money",
  "widget.savingsGoals": "Savings goals",
  "widget.spendingBudgets": "Spending and budgets",
  "widget.progressSummary": "{current} of {target}",

  // Navigation and header
  "nav.home": "Home",
  "nav.activity": "Activity",
  "nav.accounts": "Accounts",
  "nav.planning": "Planning",
  "nav.insights": "Insights",
  "nav.add": "Add",
  "header.profile": "Profile",
  "header.assistant": "AI chat",
  "header.menu": "Menu",
  "header.settings": "Settings",
  "header.notifications": "Notifications",

  // Actions
  "action.cancel": "Cancel",
  "action.confirm": "Confirm",
  "action.save": "Save",
  "action.delete": "Delete",
  "action.edit": "Edit",
  "action.close": "Close",
  "action.back": "Back",
  "action.search": "Search",
  "action.filter": "Filter",
  "action.retry": "Retry",

  // Screen states
  "state.loading": "Loading…",
  "state.empty": "Nothing here yet",
  "state.error": "Something went wrong. Please try again.",
  "state.offline": "No connection",

  // Dialogs
  "dialog.discardTitle": "Discard changes?",
  "dialog.discardMessage": "Your changes have not been saved.",
  "dialog.discardKeep": "Keep editing",
  "dialog.discardConfirm": "Discard",

  // Financial presentation (accessibility wording)
  "finance.missing": "No amount",
  "finance.unknown": "Amount unavailable",
  "finance.hidden": "Amount hidden",
  "finance.minus": "minus",
  "finance.over": "{percent} of the limit, over budget",
  "finance.progressUnavailable": "Progress unavailable",
  "finance.progressOverUnknown": "Over budget, percentage unavailable",

  // Plurals (count is a whole number)
  // Component library (VF-UI-FOUNDATION-002)
  "widget.target": "Target",
  "widget.budget": "Budget",
  "widget.monthlyContribution": "Monthly contribution",
  "widget.goalReached": "Goal reached",
  "widget.budgetUsed": "Budget fully used",
  "widget.progress": "Progress",
  "widget.moreShort": "More",
  "widget.actionFor": "{action}: {title}",
  "widget.noData": "No data yet",
  "widget.noDataHint": "Add an entry to see it here.",
  "action.clear": "Clear",
  "action.showMore": "Show options",
  "field.requiredLabel": "{label}, required",
  "select.placeholder": "Select",
  "select.empty": "No options",
  "amount.label": "{label}, {currency}",
  "amount.errorInvalid": "Enter a number, for example {example}.",
  "amount.errorAmbiguous": "Use one decimal separator and no thousands separator, for example {example}.",
  "amount.errorDecimals": "Use at most 2 decimal places.",
  "amount.errorTooLong": "This amount is too large.",
  "amount.errorIncomplete": "Finish the amount, for example {example}.",
  "finance.progressHidden": "Progress hidden",
  "a11y.unread": { one: "{count} unread", other: "{count} unread" },

  "count.accounts": { one: "{count} account", other: "{count} accounts" },
  "count.upcomingPayments": { one: "{count} upcoming payment", other: "{count} upcoming payments" },
} as const;
