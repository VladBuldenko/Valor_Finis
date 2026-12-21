// Guards the standalone-build configuration (app.json, eas.json, package.json) that
// the Node runner can check without Metro, Xcode or an EAS account. These values are
// permanent once they reach an Apple or Google account, so they must not drift by accident.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

// The unit tests run from apps/mobile (scripts/run-unit-tests.js), as does CI.
const root = process.cwd();
const readJson = (name: string) => JSON.parse(readFileSync(join(root, name), "utf8"));

const app = readJson("app.json").expo;
const eas = readJson("eas.json");
const pkg = readJson("package.json");

const IDENTIFIER = "com.vladbuldenko.valorfinis";

describe("app identity", () => {
  it("has the display name and a stable slug", () => {
    assert.equal(app.name, "Valor Finis");
    assert.equal(app.slug, "valor-finis");
  });

  it("uses one permanent identifier on both platforms", () => {
    assert.equal(app.ios.bundleIdentifier, IDENTIFIER);
    assert.equal(app.android.package, IDENTIFIER);
    assert.match(IDENTIFIER, /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/);
  });

  it("keeps the app-specific URL scheme the auth redirect depends on", () => {
    assert.equal(app.scheme, "valorfinis");
  });

  it("declares a version and initial build numbers", () => {
    assert.match(app.version, /^\d+\.\d+\.\d+$/);
    assert.match(app.ios.buildNumber, /^\d+$/);
    assert.ok(Number.isInteger(app.android.versionCode) && app.android.versionCode >= 1);
  });

  it("keeps the camera and photo permission texts and no microphone", () => {
    const entry = app.plugins.find((plugin: unknown) => Array.isArray(plugin) && plugin[0] === "expo-image-picker");

    assert.ok(entry, "expo-image-picker plugin is configured");
    assert.match(entry[1].photosPermission, /photos/);
    assert.match(entry[1].cameraPermission, /camera/);
    assert.equal(entry[1].microphonePermission, false);
  });
});

describe("eas.json", () => {
  const profiles = eas.build as Record<string, Record<string, unknown>>;

  it("defines development, preview and production plus a simulator preview", () => {
    for (const name of ["development", "preview", "preview-simulator", "production"]) {
      assert.ok(profiles[name], `profile ${name} exists`);
    }
  });

  it("builds a self-contained internal preview that needs no dev client", () => {
    assert.equal(profiles.preview.distribution, "internal");
    assert.notEqual(profiles.preview.developmentClient, true);
    assert.equal((profiles.preview.android as Record<string, unknown>).buildType, "apk");
  });

  it("builds the preview simulator variant from the preview profile without signing", () => {
    assert.equal(profiles["preview-simulator"].extends, "preview");
    assert.equal((profiles["preview-simulator"].ios as Record<string, unknown>).simulator, true);
    assert.notEqual(profiles["preview-simulator"].developmentClient, true);
  });

  it("uses a dev client only for development, and installs it", () => {
    for (const [name, profile] of Object.entries(profiles)) {
      assert.equal(profile.developmentClient === true, name === "development", name);
    }

    assert.ok(pkg.dependencies["expo-dev-client"]);
  });

  it("keeps production for the store and numbers builds remotely", () => {
    assert.equal(profiles.production.distribution, "store");
    assert.equal(eas.cli.appVersionSource, "remote");
    assert.equal(profiles.production.autoIncrement, true);
  });

  it("pins Node to the version the project requires", () => {
    const nodeVersions = Object.values(profiles).map((profile) => profile.node);

    assert.ok(nodeVersions.every((version) => version === undefined || version === "22.13.0"));
    assert.equal(profiles.base.node, "22.13.0");
    assert.equal(pkg.engines.node, ">=22.13.0");
  });

  it("selects an EAS environment per profile and sets no variables in the repository", () => {
    for (const name of ["development", "preview", "production"]) {
      assert.equal(profiles[name].environment, name);
    }

    for (const [name, profile] of Object.entries(profiles)) {
      assert.equal(profile.env, undefined, `${name} must not set env in eas.json`);
    }
  });
});

describe("no server secret reaches the app bundle", () => {
  const forbidden = /service_role|SUPABASE_SECRET|DATABASE_URL|POSTGRES_PASSWORD|JWT_SECRET/i;

  it("does not name a server secret in app.json or eas.json", () => {
    assert.doesNotMatch(readFileSync(join(root, "app.json"), "utf8"), forbidden);
    assert.doesNotMatch(readFileSync(join(root, "eas.json"), "utf8"), forbidden);
  });

  it("reads only the three public client settings from the environment", () => {
    const env = readFileSync(join(root, "src/config/env.ts"), "utf8");
    const names = [...env.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((match) => match[1]).sort();

    assert.deepEqual(names, [
      "EXPO_PUBLIC_API_URL",
      "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "EXPO_PUBLIC_SUPABASE_URL",
    ]);
  });
});
