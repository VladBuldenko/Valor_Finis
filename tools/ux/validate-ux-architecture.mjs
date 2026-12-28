// VF-UX-ARCHITECTURE-001: lightweight consistency check for docs/ux. Offline, no dependencies.
//   node tools/ux/validate-ux-architecture.mjs
// Checks (structure and consistency only; it does not prove any screen or navigation works):
//  1. the six documents exist;
//  2. every route file under apps/mobile/app (layouts excluded) appears exactly once in the mapping table of
//     03-navigation-architecture.md, with a valid action, and the table lists nothing that does not exist;
//  3. every relative Markdown link in docs/ux resolves, and every #anchor exists in its target file;
//  4. Mermaid fences are balanced and non-empty;
//  5. the six implementation phases carry the required headings.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const UX = join(ROOT, "docs/ux");
const APP = join(ROOT, "apps/mobile/app");
const DOCS = [
  "01-information-architecture.md",
  "02-screen-inventory.md",
  "03-navigation-architecture.md",
  "04-user-journeys.md",
  "05-ux-requirements.md",
  "06-frontend-implementation-plan.md",
];
const ACTIONS = new Set(["KEEP", "MOVE", "RENAME", "MERGE", "REDIRECT", "RETAIN AS SHARED SCREEN"]);
const failures = [];
const fail = (message) => failures.push(message);

for (const name of DOCS) {
  if (!existsSync(join(UX, name))) fail(`missing document docs/ux/${name}`);
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);

    return entry.isDirectory() ? walk(path) : [path];
  });
}

// 2. route mapping
const routeFiles = walk(APP)
  .map((path) => `app/${relative(APP, path).split("\\").join("/")}`)
  .filter((path) => /\.(tsx|ts)$/.test(path) && !path.endsWith("/_layout.tsx") && path !== "app/_layout.tsx")
  .sort();
// _layout.tsx at the root is part of the mapping on purpose (guards unchanged); nested layouts are rewritten, not routes.
routeFiles.push("app/_layout.tsx");

const navPath = join(UX, "03-navigation-architecture.md");
const tally = new Map();

if (existsSync(navPath)) {
  const navText = readFileSync(navPath, "utf8");
  const section = navText.split("## 11.")[1]?.split("New files (not in the table above")[0] ?? "";
  const rows = section
    .split("\n")
    .filter((line) => /^\| `app\//.test(line))
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
  const mapped = new Map();

  for (const cells of rows) {
    if (cells.length !== 5) {
      fail(`mapping row must have 5 columns: ${cells[0]}`);
      continue;
    }

    const file = cells[0].replaceAll("`", "");
    const actions = cells[2].split("+").map((action) => action.trim());

    mapped.set(file, (mapped.get(file) ?? 0) + 1);

    for (const action of actions) {
      if (!ACTIONS.has(action)) fail(`unknown action "${action}" for ${file}`);
    }

    const key = actions.join(" + ");

    tally.set(key, (tally.get(key) ?? 0) + 1);
  }

  for (const file of routeFiles) {
    if (!mapped.has(file)) fail(`route file not in the mapping: ${file}`);
  }

  for (const [file, count] of mapped) {
    if (!routeFiles.includes(file)) fail(`mapping lists a file that does not exist: ${file}`);
    if (count !== 1) fail(`mapping lists ${file} ${count} times`);
  }
}

// 3. links and anchors, 4. mermaid
const slug = (heading) =>
  heading
    .toLowerCase()
    .replace(/[`*_]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s/g, "-");

function anchors(path) {
  const found = new Set();

  for (const line of readFileSync(path, "utf8").split("\n")) {
    const match = /^#{1,6}\s+(.*)$/.exec(line);

    if (match) found.add(slug(match[1]));
  }

  return found;
}

for (const name of DOCS) {
  const path = join(UX, name);

  if (!existsSync(path)) continue;

  const text = readFileSync(path, "utf8");
  const fences = (text.match(/^```/gm) ?? []).length;

  if (fences % 2 !== 0) fail(`${name}: unbalanced code fences`);

  for (const block of text.matchAll(/```mermaid\n([\s\S]*?)```/g)) {
    if (block[1].trim().length < 10) fail(`${name}: empty mermaid block`);
  }

  const withoutCode = text.replace(/```[\s\S]*?```/g, "");

  for (const link of withoutCode.matchAll(/\]\((?!https?:|mailto:)([^)\s]+)\)/g)) {
    const [file, anchor] = link[1].split("#");
    const target = file === "" ? path : resolve(dirname(path), file);

    if (!existsSync(target)) {
      fail(`${name}: broken link ${link[1]}`);
      continue;
    }

    if (anchor && target.endsWith(".md") && !anchors(target).has(anchor)) {
      fail(`${name}: missing anchor #${anchor} in ${relative(ROOT, target)}`);
    }
  }
}

// 5. implementation plan structure
const planPath = join(UX, "06-frontend-implementation-plan.md");

if (existsSync(planPath)) {
  const plan = readFileSync(planPath, "utf8");
  const phases = [...plan.matchAll(/^### (F\d+) /gm)].map((match) => match[1]);

  if (phases.length < 5) fail(`implementation plan lists ${phases.length} phases`);

  for (const phase of phases) {
    const block = plan.split(`### ${phase} `)[1]?.split(/\n### F\d+ /)[0] ?? "";

    for (const field of ["Scope", "Dependencies", "Screens affected", "Acceptance criteria", "Testing", "Stopping condition"]) {
      if (!block.includes(`**${field}`)) fail(`phase ${phase} lacks **${field}**`);
    }
  }
}

console.log(`route files: ${routeFiles.length}`);
console.log(`mapping actions: ${[...tally].map(([action, count]) => `${action}=${count}`).join(", ")}`);

if (failures.length > 0) {
  console.error(`\nUX documentation validation FAILED (${failures.length}):`);
  for (const message of failures) console.error(` - ${message}`);
  process.exit(1);
}

console.log("UX documentation validation: OK (structure and consistency only; it does not prove a screen or a navigation works)");
