// Typing into AmountField on the real gallery screen (002B, section 8): the text
// that arrives is the text that is kept, whatever the pace. Native input itself is
// mocked: a keystroke lost before it reaches React cannot be seen here.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { registerComponentLoader } from "../component-testing/register.ts";
import { act, allText } from "../component-testing/render.ts";
import { scopeTestId, uiIds, uiScopes } from "../test-ids.ts";

registerComponentLoader({ "expo-status-bar": new URL("../component-testing/mocks/expo-status-bar.mjs", import.meta.url).href });

const { openGallery } = (await import(new URL("../../../gallery/testing/driver.ts", import.meta.url).href)) as typeof import("../../../gallery/testing/driver.ts");

const clear = scopeTestId(uiScopes.gallery.amountClear, "clear");

for (const language of ["en", "de", "uk", "ru"] as const) {
  describe(`amount entry, ${language}`, () => {
    const open = async () => {
      const gallery = await openGallery("amountFields", { language });
      const field = () => gallery.id(uiIds.gallery.amount);

      return {
        ...gallery,
        field,
        kept: (text: string, canonical: string) => {
          assert.equal(field().props.value, text);
          assert.ok(allText(gallery.renderer).includes(gallery.g("amount.canonical", { value: canonical })), canonical);
        },
      };
    };
    const prefixes = (text: string) => [...text].map((_, index) => text.slice(0, index + 1));

    it("keeps every keystroke right after opening, rendered one by one or all in one frame", async () => {
      for (const oneFrame of [false, true]) {
        for (const text of ["1000,50", "1000.50", "9876543,21"]) {
          const screen = await open();
          const canonical = text.replace(",", ".");
          // The handlers of the first render, as native would still hold them.
          const { onFocus, onChangeText } = screen.field().props as { onFocus: (event: object) => void; onChangeText: (value: string) => void };

          if (oneFrame) {
            await act(async () => { onFocus({}); prefixes(text).forEach((part) => onChangeText(part)); });
          } else {
            await act(async () => onFocus({}));
            for (const part of prefixes(text)) {
              await act(async () => screen.field().props.onChangeText(part));
              assert.equal(screen.field().props.value, part);
            }
          }

          screen.kept(text, canonical);
          await screen.close();
        }
      }
    });

    it("keeps a paste, and an entry typed again after clearing", async () => {
      const screen = await open();

      await act(async () => screen.field().props.onChangeText("1000,50"));
      screen.kept("1000,50", "1000.50");

      for (const text of ["2000,75", "3"]) {
        await screen.tap(clear);
        assert.equal(screen.field().props.value, "");
        assert.equal(screen.has(clear), false);
        await act(async () => prefixes(text).forEach((part) => screen.field().props.onChangeText(part)));
        screen.kept(text, text.replace(",", "."));
      }

      await screen.close();
    });
  });
}
