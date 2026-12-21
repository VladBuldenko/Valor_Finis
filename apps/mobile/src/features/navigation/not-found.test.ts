// D-06: the unknown-route screen. The screen cannot be mounted by the Node runner, so its
// rules are checked against the source and the pure target resolver directly.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { stripComments } from "../financial-rules/financial-rule-forbidden-copy.ts";
import type { RootRoute } from "../auth/recovery-state.ts";
import { notFoundTarget } from "./not-found-target.ts";

const code = (path: string) => stripComments(readFileSync(path, "utf8"));

describe("notFoundTarget", () => {
  it("leads every session state to a route that state may open", () => {
    const expected: Record<RootRoute, string> = {
      app: "/",
      loading: "/",
      "signed-out": "/sign-in",
      recovery: "/reset-password",
    };

    for (const [route, target] of Object.entries(expected)) {
      assert.equal(notFoundTarget(route as RootRoute), target, route);
    }
  });
});

describe("the unknown-route screen", () => {
  it("is the app's own +not-found route, not Expo Router's default", () => {
    assert.ok(existsSync("app/+not-found.tsx"));
    assert.match(code("app/+not-found.tsx"), /export default NotFoundScreen/);
  });

  it("uses the shared auth-screen frame and a plain English message", () => {
    const source = code("src/features/navigation/not-found-screen.tsx");

    assert.match(source, /AuthScreen/);
    assert.match(source, /AuthButton/);
    assert.match(source, /Page not found/);
  });

  it("never reads, shows or navigates by the unmatched URL", () => {
    const source = code("src/features/navigation/not-found-screen.tsx");

    for (const forbidden of [/usePathname/, /useLocalSearchParams/, /useGlobalSearchParams/, /useSegments/, /Linking/, /console\./]) {
      assert.doesNotMatch(source, forbidden);
    }

    assert.match(source, /router\.replace\(notFoundTarget\(route\)\)/);
  });
});
