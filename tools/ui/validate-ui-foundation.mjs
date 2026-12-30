// VF-UI-FOUNDATION-001: repository-wide checks for the Graphite foundation.
//
//   node --experimental-strip-types --disable-warning=ExperimentalWarning tools/ui/validate-ui-foundation.mjs
//     --inventory        also list legacy controls without an id, per file
//     --update-baseline  rewrite tools/ui/testid-baseline.json (review the diff)
//
// FATAL (new rules, already true today):
//   - catalogs complete for en/de/uk/ru (keys, plurals, placeholders);
//   - every registered test id is well formed and unique;
//   - every testID/testIDPrefix/testIDScope value in app source has an approved
//     origin (syntax-tree analysis; rules and limits in scan.mjs);
//   - no interactive element without an id (never present, or missing on a path
//     unrelated to an optional scope) beyond the reviewed legacy baseline;
//   - no wired uiIds entry assigned to two JSX elements;
//   - docs/ux/07-10 exist, relative links and anchors resolve, every palette hex is documented.
// REPORTED (legacy migration metrics, never fatal): controls without an id that the
// baseline covers, stale baseline entries, hard-coded colours in feature code.
// Diagnostics name a registry key, rule and position, never a rejected value.
// It checks structure and consistency only; it does not prove a screen renders or works.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { analyzeSource, compareWithBaseline, controlKey, findHexColors } from "./scan.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MOBILE = join(ROOT, "apps/mobile");
const UI = pathToFileURL(join(MOBILE, "src/ui")).href;
const failures = [];
const fail = (message) => failures.push(message);

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);

    return entry.isDirectory() ? (entry.name === "node_modules" || entry.name.startsWith(".") ? [] : walk(path)) : [path];
  });

const { catalogs, validateCatalogs, staticIdProblems, findDuplicateIds, palette, supportedLocales } = await import(`${UI}/index.ts`);
const { uiIds, uiScopes, reservedUiIds, uiItemBases, uiPickerPrefixes, pickerTestId, stateTestIds } = await import(`${UI}/test-ids.ts`);

// 1. catalogs
for (const issue of validateCatalogs(catalogs)) {
  fail(`catalog ${issue.locale} ${issue.key}: ${issue.problem}`);
}

// 2. registry. Entries are (registry key, id) so a failure names the key only.
const flat = (value, path) => (typeof value === "string" ? [[path, value]] : Object.entries(value).flatMap(([k, v]) => flat(v, `${path}.${k}`)));
const registered = [
  ...flat(uiIds, "uiIds"),
  ...flat(reservedUiIds, "reservedUiIds"),
  ...flat(uiScopes, "uiScopes"),
  ...flat(uiItemBases, "uiItemBases"),
  ...uiPickerPrefixes.flatMap((prefix, n) => ["open", "clear", "close"].map((part) => [`uiPickerPrefixes[${n}].${part}`, pickerTestId(prefix, part)])),
  ...flat(uiScopes, "uiScopes").flatMap(([path, scope]) => Object.entries(stateTestIds(scope)).map(([part, id]) => [`${path}.${part}`, id])),
];

for (const [key, id] of registered) {
  for (const problem of staticIdProblems(id)) fail(`registry ${key}: ${problem}`);
}

for (const { first, second } of findDuplicateIds(registered.map(([, id]) => id))) {
  fail(`registry ${registered[second][0]} repeats the id of ${registered[first][0]}`);
}

// 3. app source: identifier values and missing identifiers
// The development gallery follows the same identifier rules as the product.
const GALLERY = join(MOBILE, "gallery");
const sourceFiles = [...walk(join(MOBILE, "src")), ...walk(join(MOBILE, "app")), ...(existsSync(GALLERY) ? walk(GALLERY) : [])]
  .filter((path) => /\.(tsx|ts)$/.test(path) && !/\.test\./.test(path))
  .sort();
const BASELINE = join(ROOT, "tools/ui/testid-baseline.json");
const missing = [];
const usedRegistryIds = new Map();
let controlCount = 0;
let legacyColorFiles = 0;
let legacyColors = 0;

for (const file of sourceFiles) {
  const source = readFileSync(file, "utf8");
  const rel = relative(ROOT, file);
  const inUi = rel.startsWith("apps/mobile/src/ui/");

  const { hits, controls, placements } = analyzeSource(source, rel, { allowRawLiterals: inUi });

  for (const hit of hits) {
    fail(`${rel}:${hit.line}:${hit.column}: ${hit.rule} in ${hit.prop} - use the registry and builders in src/ui/test-ids.ts`);
  }

  if (rel.endsWith(".tsx")) {
    for (const control of controls) {
      controlCount += 1;

      if (!control.hasId) missing.push({ ...control, path: rel, key: controlKey(rel, control) });
    }
  }

  for (const { id, line, column } of placements) {
    usedRegistryIds.set(id, [...(usedRegistryIds.get(id) ?? []), `${rel}:${line}:${column}`]);
  }

  if (!inUi) {
    const colors = findHexColors(source);

    if (colors.length > 0) {
      legacyColorFiles += 1;
      legacyColors += colors.length;
    }
  }
}

for (const [key, places] of usedRegistryIds) {
  if (places.length > 1) fail(`${key} is placed on ${places.length} elements: ${places.join(", ")}`);
}

if (process.argv.includes("--update-baseline")) {
  const counts = new Map();

  for (const { key } of missing) counts.set(key, (counts.get(key) ?? 0) + 1);

  const entries = [...counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, count]) => ({ key, count }));

  writeFileSync(BASELINE, `${JSON.stringify({ note: "Legacy interactive elements without a testID. Entries may only be removed; adding one needs review. Key: file | component | element | what it does.", entries }, null, 2)}\n`);
  console.log(`baseline written: ${entries.length} entries, ${missing.length} controls`);
}

const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")).entries : [];

if (!existsSync(BASELINE)) fail("tools/ui/testid-baseline.json is missing");

const { added, stale } = compareWithBaseline(missing, baseline);

for (const { allowed, items } of added) {
  const where = items.map((item) => `${item.line}:${item.column}`).join(", ");

  const problem = items.some((item) => item.presence === "partial") ? `does not always have a ${items[0].idProp}` : `has no ${items[0].idProp}`;

  fail(`${items[0].path}: ${items[0].element} in ${items[0].component} ${problem} (at ${where}; baseline allows ${allowed})`);
}

// 4. documentation
const docs = ["07-graphite-standard.md", "08-design-tokens.md", "09-ui-engineering-standards.md", "10-component-contracts-and-future-ui.md"];
const slug = (heading) => heading.toLowerCase().replace(/[`*_]/g, "").replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s/g, "-");
const anchors = (path) => new Set(readFileSync(path, "utf8").split("\n").flatMap((line) => (/^#{1,6}\s+(.*)$/.exec(line) ? [slug(/^#{1,6}\s+(.*)$/.exec(line)[1])] : [])));

for (const name of docs) {
  const path = join(ROOT, "docs/ux", name);

  if (!existsSync(path)) {
    fail(`missing docs/ux/${name}`);
    continue;
  }

  const text = readFileSync(path, "utf8").replace(/```[\s\S]*?```/g, "");

  if ((readFileSync(path, "utf8").match(/^```/gm) ?? []).length % 2 !== 0) fail(`${name}: unbalanced code fences`);

  for (const link of text.matchAll(/\]\((?!https?:|mailto:)([^)\s]+)\)/g)) {
    const [file, anchor] = link[1].split("#");
    const target = file === "" ? path : resolve(dirname(path), file);

    if (!existsSync(target)) fail(`${name}: broken link ${link[1]}`);
    else if (anchor && target.endsWith(".md") && !anchors(target).has(anchor)) fail(`${name}: missing anchor #${anchor} in ${relative(ROOT, target)}`);
  }
}

const tokenDoc = join(ROOT, "docs/ux/08-design-tokens.md");

if (existsSync(tokenDoc)) {
  const text = readFileSync(tokenDoc, "utf8").toUpperCase();

  for (const [, hex] of flat(palette, "palette")) {
    if (!text.includes(hex)) fail(`08-design-tokens.md does not document palette value ${hex}`);
  }

  for (const locale of supportedLocales) {
    if (!readFileSync(tokenDoc, "utf8").includes(`\`${locale}\``) && !readFileSync(join(ROOT, "docs/ux/09-ui-engineering-standards.md"), "utf8").includes(`\`${locale}\``)) {
      fail(`locale ${locale} is not documented`);
    }
  }
}

console.log(`registered test ids: ${registered.length} (wired ${flat(uiIds, "").length}, reserved ${flat(reservedUiIds, "").length}, scopes ${flat(uiScopes, "").length}, item bases ${flat(uiItemBases, "").length})`);
console.log(`interactive elements: ${controlCount}; with an id ${controlCount - missing.length}; without ${missing.length} (legacy baseline); stale baseline entries ${stale.length}`);

if (process.argv.includes("--inventory")) {
  const perFile = new Map();

  for (const { path } of missing) perFile.set(path, (perFile.get(path) ?? 0) + 1);
  for (const [path, count] of [...perFile].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) console.log(`  ${String(count).padStart(3)}  ${path}`);
}
console.log(`locales: ${supportedLocales.join(", ")}; catalog keys: ${Object.keys(catalogs.en).length}`);
console.log(`legacy hard-coded colours outside src/ui (migration metric, not a failure): ${legacyColors} in ${legacyColorFiles} files`);

if (failures.length > 0) {
  console.error(`\nUI foundation validation FAILED (${failures.length}):`);
  for (const message of failures) console.error(` - ${message}`);
  process.exit(1);
}

console.log("UI foundation validation: OK (structure and consistency only; it does not prove a screen renders or works)");
