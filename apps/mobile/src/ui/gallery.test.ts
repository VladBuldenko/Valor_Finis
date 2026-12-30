// The development gallery: its words are complete, and nothing connects it to the
// product or the product to it. These are source checks; they run no gallery.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { galleryCatalogs } from "../../gallery/i18n.ts";
import { supportedLocales } from "./localization/locales.ts";

const MOBILE = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const GALLERY = join(MOBILE, "gallery");

const sources = (directory: string): string[] =>
  readdirSync(directory).flatMap((name) => {
    if (name === "node_modules" || name.startsWith(".")) return [];

    const path = join(directory, name);

    return statSync(path).isDirectory() ? sources(path) : /\.(ts|tsx|js)$/.test(name) ? [path] : [];
  });

// Every static import, export-from, require and import() of a source text.
const imports = (text: string): string[] =>
  [...text.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*|^\s*import\s+)["']([^"']+)["']/gm)].map((match) => match[1]);

function resolveImport(from: string, specifier: string): string {
  const base = resolve(dirname(from), specifier);
  const candidate = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]
    .find((path) => existsSync(path) && statSync(path).isFile());

  assert.ok(candidate, `unresolved import ${specifier} in ${relative(MOBILE, from)}`);

  return candidate;
}

// Everything the gallery's entry point pulls in, and the packages it names.
function graph(): { files: string[]; packages: string[] } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [join(GALLERY, "index.tsx")];

  while (queue.length > 0) {
    const file = queue.pop() as string;

    if (files.has(file)) continue;
    files.add(file);

    for (const specifier of imports(readFileSync(file, "utf8"))) {
      if (specifier.startsWith(".")) queue.push(resolveImport(file, specifier));
      else packages.add(specifier);
    }
  }

  return { files: [...files].map((file) => relative(MOBILE, file)), packages: [...packages].sort() };
}

describe("gallery isolation", () => {
  const { files, packages } = graph();

  it("reaches only the gallery itself and the UI library", () => {
    assert.ok(files.includes("gallery/gallery-app.tsx"));
    assert.deepEqual(files.filter((file) => !file.startsWith("gallery/") && !file.startsWith("src/ui/")), []);
    assert.deepEqual(files.filter((file) => file.includes("component-testing") || file.endsWith(".test.ts")), []);
  });

  it("names no network, storage, router, auth or configuration package", () => {
    // An exact list: a new package in the gallery has to be looked at.
    assert.deepEqual(packages, [
      "@expo/vector-icons/Ionicons",
      "expo",
      "expo-status-bar",
      "react",
      "react-native",
      "react-native-safe-area-context",
    ]);
  });

  it("makes no request and reads no environment", () => {
    for (const file of files) {
      assert.doesNotMatch(readFileSync(join(MOBILE, file), "utf8"), /\bfetch\s*\(|XMLHttpRequest|WebSocket|process\.env|supabase|https?:\/\//i, file);
    }
  });

  it("is imported by nothing in the product", () => {
    const product = [...sources(join(MOBILE, "app")), ...sources(join(MOBILE, "src"))].filter((file) => !file.endsWith(".test.ts"));
    const offenders = product.filter((file) => imports(readFileSync(file, "utf8")).some((specifier) => /(^|\/)gallery(\/|$)/.test(specifier)));

    assert.ok(product.length > 100);
    assert.deepEqual(offenders.map((file) => relative(MOBILE, file)), []);
  });

  it("has its own entry and leaves the product's entry alone", () => {
    assert.equal(JSON.parse(readFileSync(join(GALLERY, "package.json"), "utf8")).main, "index.tsx");
    assert.equal(JSON.parse(readFileSync(join(MOBILE, "package.json"), "utf8")).main, "expo-router/entry");
  });
});

describe("gallery words", () => {
  const catalogs = galleryCatalogs as Record<string, Record<string, unknown>>;
  const placeholders = (value: unknown) =>
    [...new Set(JSON.stringify(value).match(/\{[A-Za-z][A-Za-z0-9]*\}/g) ?? [])].sort();

  it("has the same keys and placeholders in every language", () => {
    const keys = Object.keys(catalogs.en).sort();

    assert.ok(keys.length > 100);

    for (const locale of supportedLocales) {
      assert.deepEqual(Object.keys(catalogs[locale]).sort(), keys, locale);

      for (const key of keys) {
        assert.deepEqual(placeholders(catalogs[locale][key]), placeholders(catalogs.en[key]), `${locale} ${key}`);
        assert.notEqual(JSON.stringify(catalogs[locale][key]).replace(/"/g, "").trim(), "", `${locale} ${key}`);
      }
    }
  });
});
