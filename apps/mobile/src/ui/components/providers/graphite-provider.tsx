// What library components need to know about the current user: the words, the
// number format and whether amounts are hidden. Nothing is detected from the
// device or persisted here; the host passes it in. Without a provider the
// components speak English and show amounts.
import { createContext, useContext, useMemo, type ReactNode } from "react";

import { createFormattingContext, type FormattingContext } from "../../localization/regions.ts";
import { createTranslator, type Translator } from "../../localization/translate.ts";

export type GraphiteEnvironment = {
  readonly translator: Translator;
  readonly t: Translator["t"];
  // Separators and date order. Independent of the language and of any currency.
  readonly format: FormattingContext;
  // Privacy mode. Components enforce it even if a caller forgot to.
  readonly hideAmounts: boolean;
};

export function createGraphiteEnvironment(language?: unknown, region?: unknown, hideAmounts = false): GraphiteEnvironment {
  const format = createFormattingContext(language, region);
  const translator = createTranslator(format.language);

  return { translator, t: translator.t, format, hideAmounts };
}

const GraphiteContext = createContext<GraphiteEnvironment>(createGraphiteEnvironment());

export function GraphiteProvider({ language, region, hideAmounts = false, children }: {
  language?: string;
  region?: string;
  hideAmounts?: boolean;
  children: ReactNode;
}) {
  const value = useMemo(() => createGraphiteEnvironment(language, region, hideAmounts), [language, region, hideAmounts]);

  return <GraphiteContext.Provider value={value}>{children}</GraphiteContext.Provider>;
}

export const useGraphite = (): GraphiteEnvironment => useContext(GraphiteContext);
