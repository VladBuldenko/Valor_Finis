// Structural guarantees of the foundation layer. These read source text, so they prove
// import hygiene and single-source-of-truth rules ONLY - not runtime behaviour.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const UI = dirname(fileURLToPath(import.meta.url));
const FOUNDATION_DIRS = ["tokens", "theme", "localization", "finance", "testing"];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);

    return entry.isDirectory() ? walk(path) : [path];
  });
}

// The identifier registry is part of the layer: shared app components import it.
const foundationFiles = [...FOUNDATION_DIRS.flatMap((dir) => walk(join(UI, dir))), join(UI, "test-ids.ts")].filter(
  (path) => path.endsWith(".ts") && !path.endsWith(".test.ts"),
);
const read = (path: string) => readFileSync(path, "utf8");
const importsOf = (source: string): string[] => [...source.matchAll(/(?:from|import)\s+["']([^"']+)["']/g)].map((match) => match[1]);

// Public contract -> the one module that owns it. Moving an implementation means
// updating this map; defining it a second time fails.
const OWNERS: Record<string, string> = {
  palette: "tokens/colors.ts",
  spacing: "tokens/spacing.ts",
  typographyRoles: "tokens/typography.ts",
  opacity: "tokens/opacity.ts",
  motion: "tokens/motion.ts",
  semanticColors: "theme/semantic-colors.ts",
  buttonColors: "theme/buttons.ts",
  textStyle: "theme/graphite.ts",
  createTranslator: "localization/translate.ts",
  formatMoney: "localization/format.ts",
  createFormattingContext: "localization/regions.ts",
  validateCatalogs: "localization/validate-catalogs.ts",
  presentMoney: "finance/money-presentation.ts",
  presentProgress: "finance/progress-presentation.ts",
  createInstanceKeys: "testing/instance-keys.ts",
  staticIdRules: "testing/test-id-rules.ts",
  uiIds: "test-ids.ts",
  scopeTestId: "test-ids.ts",
  itemTestId: "test-ids.ts",
  optionTestId: "test-ids.ts",
  analyzeAmount: "finance/amount-input.ts",
  goalWidgetView: "finance/widget-presentation.ts",
  spendingWidgetView: "finance/widget-presentation.ts",
  pickerTestId: "test-ids.ts",
};

describe("foundation layer boundaries", () => {
  it("each public contract exists and is defined exactly once, in its owner module", () => {
    for (const [name, owner] of Object.entries(OWNERS)) {
      const definition = new RegExp(`^export (?:const|function) ${name}\\b`, "m");
      const definedIn = foundationFiles.filter((file) => definition.test(read(file))).map((file) => relative(UI, file));

      assert.deepEqual(definedIn, [owner], name);
    }
  });

  it("the public barrel re-exports every owner module", () => {
    const reexports = (file: string): string[] =>
      [...read(file).matchAll(/^export \* from "([^"]+)";/gm)].flatMap((match) => {
        const target = resolve(dirname(file), match[1]);

        return [target, ...reexports(target)];
      });
    const exported = new Set(reexports(join(UI, "index.ts")).map((path) => relative(UI, path)));

    for (const owner of new Set(Object.values(OWNERS))) {
      assert.ok(exported.has(owner), `${owner} is not exported by index.ts`);
    }
  });

  it("identifiers are built only by the registry module", () => {
    for (const file of foundationFiles.filter((path) => relative(UI, path) !== "test-ids.ts")) {
      assert.doesNotMatch(read(file), /`\$\{(scope|prefix|base|testID\w*)\}\./, relative(UI, file));
    }
  });

  it("imports no React, React Native, Expo, router, API, storage or feature code", () => {
    const forbidden = /^(react|react-native|expo|expo-.*|@expo\/.*|@tanstack\/.*|@supabase\/.*|.*\/(api|features|lib|components)\/.*)$/;

    for (const file of foundationFiles) {
      for (const specifier of importsOf(read(file))) {
        assert.ok(!forbidden.test(specifier), `${relative(UI, file)} imports ${specifier}`);
      }
    }
  });

  it("every relative import is explicit .ts so the modules run under plain Node", () => {
    for (const file of foundationFiles) {
      for (const specifier of importsOf(read(file)).filter((value) => value.startsWith("."))) {
        assert.ok(specifier.endsWith(".ts"), `${relative(UI, file)} imports ${specifier}`);
      }
    }
  });

  it("has no circular imports", () => {
    const graph = new Map<string, string[]>();

    for (const file of foundationFiles) {
      graph.set(
        file,
        importsOf(read(file))
          .filter((value) => value.startsWith("."))
          .map((value) => resolve(dirname(file), value)),
      );
    }

    const state = new Map<string, "visiting" | "done">();
    const visit = (node: string, trail: string[]) => {
      if (state.get(node) === "done") return;
      assert.notEqual(state.get(node), "visiting", `cycle: ${[...trail, node].map((p) => relative(UI, p)).join(" -> ")}`);
      state.set(node, "visiting");

      for (const next of graph.get(node) ?? []) {
        visit(next, [...trail, node]);
      }

      state.set(node, "done");
    };

    for (const node of graph.keys()) visit(node, []);
  });

  it("raw colour literals exist only in tokens/colors.ts", () => {
    for (const file of foundationFiles) {
      if (file.endsWith(join("tokens", "colors.ts"))) continue;

      const code = read(file).replace(/\/\/.*$/gm, "");

      assert.doesNotMatch(code, /#[0-9A-Fa-f]{6}\b/, relative(UI, file));
    }
  });

  it("declares no font-size, spacing or radius numbers outside the token files", () => {
    for (const file of foundationFiles.filter((path) => /(theme|finance|localization|testing)/.test(relative(UI, path)))) {
      assert.doesNotMatch(read(file), /\b(fontSize|borderRadius|padding\w*|margin\w*)\s*:\s*\d/, relative(UI, file));
    }
  });

  it("legacy facade modules hold no values of their own", () => {
    const graphite = read(join(UI, "graphite.ts"));

    assert.doesNotMatch(graphite.replace(/\/\/.*$/gm, ""), /#[0-9A-Fa-f]{6}\b/);
    assert.match(read(join(UI, "graphite-copy.ts")), /createTranslator/);
  });
});
