// For tests only: drives the real gallery through its own controls, over the
// mocked React Native. The gallery's entry never imports this file.
import assert from "node:assert/strict";
import { createElement } from "react";

import { createGalleryText, type GalleryKey, type GalleryText } from "../i18n.ts";
import type { Locale } from "../../src/ui/localization/locales.ts";
import { optionTestId, scopeTestId, uiIds, uiScopes, type TestIdScope } from "../../src/ui/test-ids.ts";
import { sessionInstanceKeys } from "../../src/ui/testing/session-instance-keys.ts";
import { registerComponentLoader } from "../../src/ui/component-testing/register.ts";
import { act, byTestID, hosts, one, press, render, type Renderer } from "../../src/ui/component-testing/render.ts";

(globalThis as { __DEV__?: boolean }).__DEV__ = true;
registerComponentLoader({ "expo-status-bar": new URL("../../src/ui/component-testing/mocks/expo-status-bar.mjs", import.meta.url).href });

const { GalleryApp } = await import("../gallery-app.tsx");

export type Section =
  | "overview" | "typography" | "colors" | "icons" | "buttons" | "textFields" | "amountFields" | "selectFields" | "cards" | "goalWidget"
  | "spendingWidget" | "progress" | "states" | "sheets" | "dialogs" | "localization" | "accessibility" | "privacy" | "responsive";

const option = (scope: TestIdScope, kind: string, key: string) => optionTestId(scope, sessionInstanceKeys.keyFor(kind, key, scope));

export type Gallery = Awaited<ReturnType<typeof openGallery>>;

export async function openGallery(section: Section, { language = "en" as Locale, hidden = false } = {}) {
  const renderer: Renderer = await render(createElement(GalleryApp));
  let current = language;
  const g: GalleryText = ((key: GalleryKey, parameters?: never) => createGalleryText(current)(key, parameters as never)) as GalleryText;
  const id = (value: string) => one(renderer, value);

  const gallery = {
    renderer,
    g,
    id,
    has: (value: string) => byTestID(renderer, value).length === 1,
    tap: (value: string) => press(id(value)),
    async language(next: Locale) {
      await press(id(option(uiScopes.gallery.language, "gallery_language", next)));
      current = next;
    },
    privacy: () => press(id(uiIds.gallery.privacy)),
    reset: async () => {
      await press(id(uiIds.gallery.reset));
      current = "en";
    },
    back: () => press(id(scopeTestId(uiScopes.gallery.nav, "close"))),
    go: (next: Section) => press(id(option(uiScopes.gallery.nav, "gallery_section", next))),
    // A choice in a SelectField, by the option's stable key.
    async choose(scope: TestIdScope, key: string) {
      await press(id(scopeTestId(scope, "open")));
      await press(id(option(scope, "select_option", key)));
    },
    selected: (scope: TestIdScope): string => id(scopeTestId(scope, "open")).props.accessibilityValue.text,
    // An entry of a widget's More menu.
    async menu(widget: TestIdScope, item: "change" | "period" | "customize" | "hide") {
      await press(id(scopeTestId(widget, "more")));
      await press(id(option(uiScopes.gallery.widgetMore, "widget_menu", item)));
    },
    openSheets: () => hosts(renderer, "rn-Modal").length,
    async close() {
      await act(async () => renderer.unmount());
    },
  };

  if (language !== "en") await gallery.language(language);
  if (hidden) await gallery.privacy();
  await gallery.go(section);
  assert.ok(gallery.has(scopeTestId(uiScopes.gallery.nav, "close")));

  return gallery;
}
