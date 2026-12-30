// Node module hooks for rendering .tsx under `node --test`: TypeScript (already a
// devDependency) transpiles JSX, React Native and native-backed packages are
// replaced by light mocks, and extensionless app imports are resolved as Metro does.
//
// This proves component LOGIC and props on host elements. It does NOT prove native
// layout, gestures, screen-reader behaviour or anything a device does.
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ts = createRequire(import.meta.url)("typescript");
let aliases = {};

export function initialize(data) {
  aliases = data?.aliases ?? {};
}

const SUFFIXES = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
const ours = (url) => url?.startsWith("file:") && !url.includes("/node_modules/");

export async function resolve(specifier, context, nextResolve) {
  if (Object.hasOwn(aliases, specifier)) {
    return { url: aliases[specifier], shortCircuit: true };
  }

  if (specifier.startsWith(".") && ours(context.parentURL)) {
    const base = fileURLToPath(new URL(specifier, context.parentURL));

    for (const suffix of SUFFIXES) {
      const candidate = base + suffix;

      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (ours(url) && /\.tsx?$/.test(url)) {
    const fileName = fileURLToPath(url);
    const { outputText } = ts.transpileModule(readFileSync(fileName, "utf8"), {
      fileName,
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, isolatedModules: true },
    });

    return { format: "module", source: outputText, shortCircuit: true };
  }

  return nextLoad(url, context);
}
