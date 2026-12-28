export const languages = ["en", "de", "uk", "ru"] as const;
export type Language = (typeof languages)[number];

const en = {
  details: "Details", assistant: "AI chat", more: "More actions",
  saved: "Saved", spent: "Spent", remaining: "Remaining", overBudget: "Over budget",
};
type Copy = Record<keyof typeof en, string>;

const messages: Record<Language, Copy> = {
  en,
  de: {
    details: "Details", assistant: "KI-Chat", more: "Weitere Aktionen",
    saved: "Gespart", spent: "Ausgegeben", remaining: "Übrig", overBudget: "Budget überschritten",
  },
  uk: {
    details: "Деталі", assistant: "Чат із ШІ", more: "Інші дії",
    saved: "Накопичено", spent: "Витрачено", remaining: "Залишок", overBudget: "Перевищення бюджету",
  },
  ru: {
    details: "Детали", assistant: "AI-чат", more: "Другие действия",
    saved: "Накоплено", spent: "Потрачено", remaining: "Остаток", overBudget: "Превышение бюджета",
  },
};

export function graphiteCopy(locale = "en"): Readonly<Copy> {
  const language = locale.trim().toLowerCase().split(/[-_]/)[0];
  return messages[languages.find((key) => key === language) ?? "en"];
}
