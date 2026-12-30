import { createContext, useContext } from "react";

import type { Locale } from "../src/ui/localization/locales.ts";
import type { FormattingRegion } from "../src/ui/localization/regions.ts";
import type { GalleryText } from "./i18n.ts";

export type RegionChoice = FormattingRegion | "auto";

export type GalleryState = {
  g: GalleryText;
  language: Locale;
  region: RegionChoice;
  setRegion: (region: RegionChoice) => void;
};

export const GalleryContext = createContext<GalleryState | null>(null);

export function useGallery(): GalleryState {
  const state = useContext(GalleryContext);

  if (!state) throw new Error("useGallery outside the gallery");

  return state;
}
