import type { en } from "./en.ts";
import type { MessageValue } from "./types.ts";

// Every key of the English source catalog, and nothing else. A translation that
// omits a key, or adds one, fails type-checking.
export type MessageKey = keyof typeof en;
export type Catalog = { readonly [K in MessageKey]: MessageValue };
