// D-01 guard. On iOS a ScrollView without keyboardShouldPersistTaps="handled" spends the first
// tap on dismissing the keyboard, so a Save/Send button under an open keyboard needs two taps.
// Every ScrollView that hosts a form must therefore set it. The screens cannot be mounted by
// the Node runner, so this scans the source: the form containers listed here (every file that
// renders a TextInput, plus the screens that host form components defined elsewhere) must not
// regress.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);

    if (entry.isDirectory()) {
      return entry.name === "node_modules" ? [] : sourceFiles(path);
    }

    return /\.tsx$/.test(entry.name) ? [path] : [];
  });
}

// The full opening tag of every <ScrollView ...>, read with brace matching because props
// such as onRefresh={() => ...} contain ">" themselves.
function scrollViewOpeningTags(source: string): string[] {
  const tags: string[] = [];
  let from = source.indexOf("<ScrollView");

  while (from !== -1) {
    let depth = 0;
    let end = from;

    for (; end < source.length; end += 1) {
      const char = source[end];

      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      else if (char === ">" && depth === 0) break;
    }

    tags.push(source.slice(from, end + 1));
    from = source.indexOf("<ScrollView", end);
  }

  return tags;
}

// Screens whose TextInputs live in a child component defined in another file.
const FORM_HOSTS = [
  "src/features/financial-rules/rule-editor-screen.tsx",
  "src/features/future-obligations/future-obligation-create-screen.tsx",
  "src/features/future-obligations/future-obligation-edit-screen.tsx",
  "src/features/goals/goal-detail-screen.tsx",
];

const files = [...sourceFiles("src"), ...sourceFiles("app")].filter((path) => !/\.test\./.test(path));
const formFiles = files.filter((path) => readFileSync(path, "utf8").includes("<TextInput") || FORM_HOSTS.includes(path));

// An option list inside a Modal holds no text field and no submit button.
const isOptionList = (tag: string) => /modalOptionList/.test(tag);

// ScrollViews in a host file that hold no text field (the rule-type chooser of the new-rule
// screen is a list of buttons). Counted per file, so a new unguarded form cannot hide here.
const NON_FORM_SCROLLVIEWS: Record<string, number> = {
  "src/features/financial-rules/rule-editor-screen.tsx": 1,
};

describe("D-01: a tap on a button under an open keyboard must not be spent on dismissing it", () => {
  it("finds the form screens it is meant to guard", () => {
    assert.ok(formFiles.length >= 20, `only ${formFiles.length} form files found`);

    for (const host of FORM_HOSTS) {
      assert.ok(formFiles.includes(host), host);
    }
  });

  for (const path of formFiles) {
    it(`${path}: every form ScrollView sets keyboardShouldPersistTaps="handled"`, () => {
      const tags = scrollViewOpeningTags(readFileSync(path, "utf8")).filter((tag) => !isOptionList(tag));
      const unguarded = tags.filter((tag) => !/keyboardShouldPersistTaps="handled"/.test(tag));

      assert.ok(
        unguarded.length <= (NON_FORM_SCROLLVIEWS[path] ?? 0),
        `${unguarded.length} unguarded: ${unguarded.map((tag) => tag.replace(/\s+/g, " ").slice(0, 100)).join(" | ")}`,
      );
    });
  }

  it("no form uses the 'never' mode or turns the setting off", () => {
    for (const path of formFiles) {
      assert.doesNotMatch(readFileSync(path, "utf8"), /keyboardShouldPersistTaps=\{?["']?(never|false)/, path);
    }
  });
});
