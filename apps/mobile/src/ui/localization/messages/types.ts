import type { PluralCategory } from "../plural.ts";

// A message is plain text, or one text per plural category (with {count}).
export type PluralForms = { readonly [C in PluralCategory]?: string } & { readonly other: string };
export type MessageValue = string | PluralForms;
