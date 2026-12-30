// Every gallery section, opened through its own button in every language, with a
// mocked React Native. It proves the sections mount and keep amounts hidden in
// privacy mode. It does not prove anything about layout or a device.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createElement } from "react";

import { createGalleryText, galleryCatalogs, type GalleryKey } from "../../gallery/i18n.ts";
import { registerComponentLoader } from "./component-testing/register.ts";
import { act, exposed, hosts, one, press, render, textOf, type Renderer } from "./component-testing/render.ts";
import { supportedLocales } from "./localization/locales.ts";
import { uiIds } from "./test-ids.ts";

(globalThis as { __DEV__?: boolean }).__DEV__ = true;
registerComponentLoader({ "expo-status-bar": new URL("./component-testing/mocks/expo-status-bar.mjs", import.meta.url).href });

const { GalleryApp } = await import("../../gallery/gallery-app.tsx");

const titles = (Object.keys(galleryCatalogs.en) as GalleryKey[]).filter((key) => key.startsWith("nav."));
// An amount and its currency in one string. The empty amount field's example
// ("12.50") and its currency label are two strings and hold nobody's money.
const MONEY = /\d[\d \u00A0\u202F.,'’]*[.,]\d{2}[ \u00A0\u202F](EUR|CHF|USD|UAH)/;

function button(renderer: Renderer, label: string) {
  const found = hosts(renderer).filter((node) => node.props.onPress && (node.props.accessibilityLabel === label || textOf(node) === label));

  assert.ok(found.length > 0, `no button "${label}"`);

  return found[0];
}

async function visit(language: (typeof supportedLocales)[number], hidden: boolean, check: (title: GalleryKey, renderer: Renderer) => void) {
  const g = createGalleryText(language);
  const errors: unknown[][] = [];
  const original = console.error;

  console.error = (...args: unknown[]) => void errors.push(args);

  try {
    const renderer = await render(createElement(GalleryApp));

    await press(button(renderer, createGalleryText("en")("app.language", { name: language.toUpperCase() })));
    if (hidden) await press(one(renderer, uiIds.gallery.privacy));

    for (const title of titles) {
      await press(button(renderer, g(title)));
      check(title, renderer);
      await press(button(renderer, g("app.back")));
    }

    await act(async () => renderer.unmount());
  } finally {
    console.error = original;
  }

  assert.deepEqual(errors.filter((args) => !String(args[0]).includes("react-test-renderer is deprecated")), []);
}

describe("gallery screens (rendered, mocked native layer)", () => {
  it("lists all 19 sections", () => {
    assert.equal(titles.length, 19);
  });

  for (const language of supportedLocales) {
    it(`opens every section in ${language} without an error or a raw key`, async () => {
      await visit(language, false, (title, renderer) => {
        assert.doesNotMatch(exposed(renderer), /(^|\n)(nav|app|widget|fields|amount|state|demo)\.[a-zA-Z]+(\n|$)/, title);
      });
    });
  }

  it("shows no amount of money in any section while amounts are hidden", async () => {
    let visibleSomewhere = 0;

    await visit("en", false, (_title, renderer) => void (visibleSomewhere += MONEY.test(exposed(renderer)) ? 1 : 0));
    assert.ok(visibleSomewhere >= 5, "the money pattern must find amounts when they are visible");

    await visit("en", true, (title, renderer) => {
      assert.equal(exposed(renderer).match(MONEY)?.[0], undefined, title);
    });
  });
});
