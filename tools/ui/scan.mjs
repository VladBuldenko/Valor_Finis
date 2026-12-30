// Source analysis used by validate-ui-foundation.mjs (and unit-tested).
//
// TS/TSX is read with the TypeScript compiler API: syntax trees plus lexical name
// resolution inside one file. No type checker is run (it would need the whole
// program and would not say where a string came from) and nothing is installed.
//
// Every identifier value is traced to its ORIGIN. Only these origins are approved:
//   1. uiIds, uiScopes, uiItemBases, uiPickerPrefixes imported from src/ui/test-ids
//      (also through src/ui, a renamed or namespace import, element access with a
//      literal key, or a local const alias);
//   2. a builder of that module, with an approved selector (and, for itemTestId and
//      optionTestId, a key from sessionInstanceKeys.keyFor or a forwarded `instanceKey`);
//   3. FORWARDING: a value read from a function parameter under the name testID,
//      testIDPrefix or testIDScope, passed on under the SAME name. Safe because
//      every JSX attribute and object property with those names is checked here;
//   4. a local const or a function of the same file that leads only to 1-3.
// Everything else is rejected, including anything whose origin cannot be traced.
// An approved origin must also fit the prop that receives it (ROLES): a scope,
// picker prefix or item base is not a complete testID.
//
// WHAT IT CANNOT SEE (documented, not guessed): what a caller outside JSX puts in a
// forwarded prop; objects mutated through aliases or Object.assign; controls made
// with createElement (tsc still requires the ids of a composite library component),
// spreads from imports, Alert.alert buttons or third-party internals; whether two
// placements are ever on screen together; one element rendered several times. Clean
// output is a syntax-level statement, not a proof about runtime values.
//
// Diagnostics carry a rule, a prop and a position, NEVER the rejected text.
import { createRequire } from "node:module";
import { posix } from "node:path";

const ts = createRequire(new URL("../../apps/mobile/package.json", import.meta.url))("typescript");

const ID_PROPS = new Set(["testID", "testIDPrefix", "testIDScope"]);
// Builders of the registry module; approved only when imported from it.
const BUILDERS = new Set(["itemTestId", "optionTestId", "scopeTestId", "stateTestIds", "pickerTestId"]);
// These take an instance key as their second argument.
const KEYED_BUILDERS = new Set(["itemTestId", "optionTestId"]);
const REGISTRY_ROOTS = new Set(["uiIds", "uiScopes", "uiItemBases", "uiPickerPrefixes"]);
// Modules are matched by resolved path, so a local file named test-ids is not trusted.
const REGISTRY_MODULES = new Set(["apps/mobile/src/ui/test-ids", "apps/mobile/src/ui"]);
const KEYS_MODULE = "apps/mobile/src/ui/testing/session-instance-keys";
const LIBRARY_MODULE = "apps/mobile/src/ui/components";

// What each id prop may receive. Only a uiIds entry or a builder result is a
// complete identifier; scopes, prefixes and item bases are inputs that a shared
// component or a builder expands. Forwarding must keep the prop name.
const ROLES = {
  testID: { roots: new Set(["uiIds"]), built: true, rule: "incomplete-identifier" },
  testIDScope: { roots: new Set(["uiScopes"]), built: false, rule: "wrong-identifier-role" },
  // Which uiIds entries are registered prefixes is enforced by the type and pickerTestId.
  testIDPrefix: { roots: new Set(["uiIds", "uiPickerPrefixes"]), built: false, rule: "wrong-identifier-role" },
};

const HANDLERS = ["onPress", "onLongPress", "onPressIn", "onPressOut"];
// Components that are a control whenever rendered.
const ALWAYS = new Set(["TextInput", "Switch", "Button", "Slider", "RefreshControl"]);
// Components that are a control only when given a press handler.
const WHEN_PRESSABLE = new Set([
  "Pressable", "TouchableOpacity", "TouchableHighlight", "TouchableWithoutFeedback", "TouchableNativeFeedback", "Text", "Card",
]);
// Project wrappers with a KNOWN id contract: element -> the prop that carries it.
const WRAPPERS = { AccountPicker: "testIDPrefix", RetryAction: "testIDScope", LoadError: "testIDScope", InlineError: "testIDScope", QueryBoundary: "testIDScope" };
// Component library elements. Matched only when they come from the library, so a
// feature's own component of the same name is judged by its own elements.
//   ids    props that must always carry an identifier; `when` limits that to
//          elements that have one of these props, because only then is there a control
//   parts  the ids the component builds from its scope: true, or the prop that
//          makes the part appear. Two elements must not build the same one.
// identifiers.test.ts renders every component and compares it with `parts`.
export const LIBRARY = {
  IconButton: { ids: ["testID"] },
  TextField: { ids: ["testID"] },
  AmountField: { ids: ["testID", "testIDScope"], parts: { clear: true } },
  SelectField: { ids: ["testIDScope"], parts: { open: true, sheet: true, close: true, backdrop: true, loading: true } },
  FinancialWidget: { ids: ["testIDScope"], parts: { card: true, details: true, assistant: true, more: true, loading: true, error: true, retry: true } },
  BottomSheet: { ids: ["testIDScope"], parts: { sheet: true, close: true, backdrop: true } },
  ConfirmDialog: { ids: ["testIDScope"], parts: { sheet: true, confirm: true, cancel: true } },
  LoadingState: { ids: [], parts: { loading: true } },
  EmptyState: { ids: ["testIDScope"], when: ["action", "secondaryAction"], parts: { empty: true, action: "action", secondary: "secondaryAction" } },
  ErrorState: { ids: ["testIDScope"], parts: { error: true, retry: "onRetry", action: "action" } },
  ScreenContainer: { ids: ["testIDScope"], when: ["onRefresh"], parts: { refresh: "onRefresh" } },
};
// Attributes that describe what a control does; the first one present names it in
// the baseline, so an identity survives moving lines and reformatting.
const SIGNATURE_PROPS = ["onPress", "onLongPress", "onValueChange", "onChangeText", "onRetry", "onChange", "href", "title", "placeholder", "query", "what"];

const parse = (source, fileName) =>
  ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

const visit = (node, callback) => {
  callback(node);
  ts.forEachChild(node, (child) => visit(child, callback));
};

const unwrap = (node) => {
  let current = node;

  while (
    current &&
    (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isNonNullExpression(current) ||
      ts.isTypeAssertionExpression(current) || ts.isSatisfiesExpression?.(current))
  ) {
    current = current.expression;
  }

  return current;
};

// The literal name of a property, key or element access; null when computed.
function literalKey(node) {
  if (!node) return null;
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) return node.text;
  if (ts.isComputedPropertyName(node)) return ts.isStringLiteralLike(node.expression) ? node.expression.text : null;

  return null;
}

function modulePath(specifier, fileName) {
  let path = specifier;

  if (specifier.startsWith(".")) path = posix.join(posix.dirname(fileName), specifier);
  else if (specifier.startsWith("@/")) path = `apps/mobile/${specifier.slice(2)}`;

  return path.replace(/\.[jt]sx?$/, "").replace(/\/index$/, "");
}

// ---- lexical name resolution ------------------------------------------------

function patternBindings(name, add, path = [], defaults = []) {
  if (ts.isIdentifier(name)) {
    add(name.text, { path, defaults, id: name });
    return;
  }

  name.elements.forEach((element) => {
    if (!ts.isBindingElement(element)) return;

    const key = element.dotDotDotToken ? undefined : ts.isArrayBindingPattern(name) ? null : literalKey(element.propertyName ?? element.name);
    const nextDefaults = element.initializer ? [...defaults, element.initializer] : defaults;

    // A rest element stands for the same object it was taken from.
    patternBindings(element.name, add, key === undefined ? path : [...path, key], nextDefaults);
  });
}

function declaredIn(scope) {
  const names = new Map();
  const set = (name, binding) => names.set(name, binding);
  const variableList = (list) => {
    const kind = list.flags & ts.NodeFlags.Const ? "const" : "variable";

    for (const declaration of list.declarations) {
      patternBindings(declaration.name, (name, info) => set(name, { kind, initializer: declaration.initializer, ...info }));
    }
  };

  if (ts.isFunctionLike(scope)) {
    scope.parameters.forEach((parameter, index) => {
      patternBindings(parameter.name, (name, info) =>
        set(name, { kind: "parameter", index, owner: scope, ...info, defaults: parameter.initializer ? [parameter.initializer, ...info.defaults] : info.defaults }));
    });

    if (ts.isFunctionExpression(scope) && scope.name) set(scope.name.text, { kind: "function", node: scope });
  }

  if ((ts.isForStatement(scope) || ts.isForOfStatement(scope) || ts.isForInStatement(scope)) && scope.initializer && ts.isVariableDeclarationList(scope.initializer)) {
    variableList(scope.initializer);
  }

  if (ts.isCatchClause(scope) && scope.variableDeclaration) {
    patternBindings(scope.variableDeclaration.name, (name, info) => set(name, { kind: "variable", ...info }));
  }

  const statements = ts.isSourceFile(scope) || ts.isBlock(scope) || ts.isModuleBlock(scope)
    ? scope.statements
    : ts.isCaseBlock(scope) ? scope.clauses.flatMap((clause) => [...clause.statements]) : [];

  for (const statement of statements) {
    if (ts.isVariableStatement(statement)) variableList(statement.declarationList);
    else if (ts.isFunctionDeclaration(statement) && statement.name) set(statement.name.text, { kind: "function", node: statement });
    else if (ts.isImportDeclaration(statement) && statement.importClause) {
      const from = statement.moduleSpecifier.text;
      const { name, namedBindings } = statement.importClause;

      if (name) set(name.text, { kind: "import", from, imported: "default" });
      if (namedBindings && ts.isNamespaceImport(namedBindings)) set(namedBindings.name.text, { kind: "import", from, imported: "*" });
      if (namedBindings && ts.isNamedImports(namedBindings)) {
        for (const element of namedBindings.elements) {
          set(element.name.text, { kind: "import", from, imported: (element.propertyName ?? element.name).text });
        }
      }
    }
  }

  return names;
}

function createResolver(file) {
  const cache = new WeakMap();
  const namesOf = (scope) => {
    if (!cache.has(scope)) cache.set(scope, declaredIn(scope));

    return cache.get(scope);
  };
  // Names whose members are assigned somewhere: their initial value is not trusted.
  const mutated = new Set();

  visit(file, (node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      let target = node.left;

      if (!ts.isPropertyAccessExpression(target) && !ts.isElementAccessExpression(target)) return;
      while (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) target = unwrap(target.expression);
      if (ts.isIdentifier(target)) mutated.add(target.text);
    }
  });

  const lookup = (name, from) => {
    for (let node = from; node; node = node.parent) {
      const binding = namesOf(node).get(name);

      if (binding) return binding;
    }

    return undefined;
  };

  return { fileName: file.fileName, lookup, mutated };
}

// ---- value origins ------------------------------------------------------------

const ABSENT = { kind: "absent", guarded: false };
const rejected = (rule) => ({ kind: "rejected", rule });
// What an outcome means once it is used as an identifier.
function asIdentifier(outcome) {
  if (outcome.kind === "parameter") return rejected(outcome.member ? "unapproved-source" : "unverified-source");

  return ["absent", "rejected", "registry", "built", "forwarded"].includes(outcome.kind) ? outcome : rejected("unapproved-source");
}

// An approved value, checked against the prop that receives it.
function inRole(outcome, prop) {
  const role = ROLES[prop];
  const fits =
    outcome.kind === "registry" ? role.roots.has(outcome.path[0])
    : outcome.kind === "built" ? role.built
    : outcome.kind === "forwarded" ? outcome.from === prop
    : true;

  return fits ? outcome : rejected(role.rule);
}

// Also applied to branches that cannot run: data does not belong there either.
const problemsOf = (outcomes) => outcomes.map(asIdentifier).filter((o) => o.kind === "rejected");

function returnedExpressions(fn) {
  if (!fn.body) return { expressions: [], fallsThrough: true };
  if (!ts.isBlock(fn.body)) return { expressions: [fn.body], fallsThrough: false };

  const expressions = [];
  const walk = (node) => {
    if (ts.isReturnStatement(node)) expressions.push(node.expression);
    if (!ts.isFunctionLike(node)) ts.forEachChild(node, walk);
  };

  ts.forEachChild(fn.body, walk);

  const last = fn.body.statements.at(-1);

  return { expressions, fallsThrough: !last || !(ts.isReturnStatement(last) || ts.isThrowStatement(last)) };
}

// true/false when the condition is a literal, otherwise null.
function literalTruth(expression) {
  const node = unwrap(expression);

  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword || node.kind === ts.SyntaxKind.NullKeyword) return false;
  if (ts.isIdentifier(node) && node.text === "undefined") return false;
  if (ts.isStringLiteralLike(node)) return node.text !== "";

  return null;
}

// Absence is legitimate ("guarded") only when the condition reads a forwarded id
// prop, or the very parameter the identifier in the other branch is built from.
function guards(condition, branches, context, state) {
  const selectors = new Set(branches.flatMap((o) => [...(o.selectors ?? [])]));
  let found = false;

  visit(condition, (node) => {
    if (found || !(ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))) return;
    if (ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) return;

    found = evaluate(node, context, state).some((o) => o.kind === "forwarded" || (o.kind === "parameter" && !o.member && selectors.has(o.id)));
  });

  return found;
}

const guard = (outcomes, guarded) => (guarded ? outcomes.map((o) => (o.kind === "absent" ? { ...o, guarded: true } : o)) : outcomes);

function member(outcome, key, state) {
  switch (outcome.kind) {
    case "absent":
    case "rejected":
      return [outcome];
    case "registry":
      return [key === null ? rejected("dynamic-registry-access") : { ...outcome, path: [...outcome.path, key] }];
    case "namespace":
      return [imported(outcome.module, key)];
    case "keys":
      return [key === "keyFor" ? { kind: "keyFor" } : rejected("unapproved-source")];
    case "states":
      return [{ kind: "built", selectors: outcome.selectors }];
    case "parameter":
      return [ID_PROPS.has(key) ? { kind: "forwarded", from: key } : { ...outcome, member: true, name: key }];
    case "object": {
      const properties = outcome.node.properties;
      const found = properties.findLast((p) => !ts.isSpreadAssignment(p) && literalKey(p.name) === key);

      if (key === null || (!found && properties.some(ts.isSpreadAssignment))) return [rejected("unverified-source")];
      if (!found) return [ABSENT];
      if (ts.isShorthandPropertyAssignment(found)) return evaluate(found.name, outcome.context, state);
      if (ts.isPropertyAssignment(found)) return evaluate(found.initializer, outcome.context, state);

      return [rejected("unapproved-source")];
    }
    default:
      return [rejected("unapproved-source")];
  }
}

function imported(module, name) {
  if (REGISTRY_MODULES.has(module)) {
    if (REGISTRY_ROOTS.has(name)) return { kind: "registry", path: [name] };
    if (BUILDERS.has(name)) return { kind: "builder", name };
    if (name === "reservedUiIds") return rejected("reserved-id");
  }

  if (module === KEYS_MODULE && name === "sessionInstanceKeys") return { kind: "keys" };

  return rejected("unverified-source");
}

// A parameter read through `path`: forwarding when the last name is an id prop.
function fromParameter(binding) {
  const last = binding.path.at(-1);

  if (ID_PROPS.has(last)) return { kind: "forwarded", from: last };

  return { kind: "parameter", id: binding.id, path: binding.path, member: binding.path.length > 1, name: last ?? binding.id.text };
}

function resolveName(node, context, state) {
  const binding = state.resolver.lookup(node.text, node);

  if (!binding) return node.text === "undefined" ? [ABSENT] : [rejected("unverified-source")];
  if (state.seen.has(binding)) return [rejected("unverified-source")];

  const next = { ...state, seen: new Set(state.seen).add(binding) };
  // The value of `start`, then the destructured path down to this name.
  const through = (start, at) => binding.path.reduce((values, key) => values.flatMap((v) => member(v, key, next)), evaluate(start, at, next));
  const withDefaults = (values) =>
    binding.defaults.length === 0 ? values : [...values, ...problemsOf(binding.defaults.flatMap((d) => evaluate(d, context, next)))];

  switch (binding.kind) {
    case "import": {
      const module = modulePath(binding.from, state.resolver.fileName);

      return [binding.imported === "*" ? { kind: "namespace", module } : imported(module, binding.imported)];
    }
    case "function":
      return [{ kind: "function", node: binding.node, context }];
    case "const":
      if (state.resolver.mutated.has(node.text) || !binding.initializer) return [rejected("unverified-source")];

      return withDefaults(through(binding.initializer, context));
    case "parameter": {
      // Inside a followed local function the parameter is the caller's argument.
      const argument = context.arguments.get(binding.id);

      if (argument) return withDefaults(through(argument.node, argument.context));

      return withDefaults([fromParameter(binding)]);
    }
    default:
      return [rejected("unverified-source")];
  }
}

const approvedSelector = (o) => o.kind === "registry" || o.kind === "forwarded" || (o.kind === "parameter" && !o.member);
const approvedKey = (o) => o.kind === "key" || (o.kind === "parameter" && o.name === "instanceKey");

function build(name, call, context, state) {
  const selector = call.arguments[0] ? evaluate(call.arguments[0], context, state) : [];
  const keyed = KEYED_BUILDERS.has(name);
  const key = keyed && call.arguments[1] ? evaluate(call.arguments[1], context, state) : [];

  if (selector.length === 0 || !selector.every(approvedSelector) || (keyed && (key.length === 0 || !key.every(approvedKey)))) {
    return [rejected("unapproved-builder-argument")];
  }

  const selectors = new Set(selector.filter((o) => o.kind === "parameter").map((o) => o.id));
  // <scope>.<part> of a registry scope is one fixed id, so its placements are counted.
  const part = name === "scopeTestId" && call.arguments[1] ? unwrap(call.arguments[1]) : null;
  const ids = part && ts.isStringLiteralLike(part) ? selector.filter((o) => o.kind === "registry").map((o) => [...o.path, part.text].join(".")) : [];

  return [{ kind: name === "stateTestIds" ? "states" : "built", selectors, ids }];
}

// Follows a function declared in this file, with its parameters bound to the call.
function follow(fn, call, context, state) {
  if (state.seen.has(fn.node)) return [rejected("unverified-source")];

  const bound = new Map(fn.context.arguments);

  fn.node.parameters.forEach((parameter, index) => {
    const node = call.arguments[index] ?? parameter.initializer;

    patternBindings(parameter.name, (_, info) => bound.set(info.id, node ? { node, context } : { node: ts.factory.createNull(), context }));
  });

  const next = { ...state, seen: new Set(state.seen).add(fn.node) };
  const { expressions, fallsThrough } = returnedExpressions(fn.node);
  const values = expressions.flatMap((e) => (e ? evaluate(e, { arguments: bound }, next) : [ABSENT]));

  return fallsThrough ? [...values, ABSENT] : values;
}

// Every value the expression can have, as origins.
function evaluate(expression, context, state) {
  const node = unwrap(expression);

  if (!node) return [rejected("unsupported-expression")];
  if (ts.isStringLiteralLike(node)) return [node.text === "" ? ABSENT : rejected("raw-literal")];
  if (ts.isTemplateExpression(node)) return [rejected("template-construction")];
  if (node.kind === ts.SyntaxKind.NullKeyword || node.kind === ts.SyntaxKind.FalseKeyword || ts.isVoidExpression(node)) return [ABSENT];
  if (ts.isIdentifier(node)) return resolveName(node, context, state);
  if (ts.isObjectLiteralExpression(node)) return [{ kind: "object", node, context }];
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return [{ kind: "function", node, context }];

  if (ts.isConditionalExpression(node)) {
    const truth = literalTruth(node.condition);
    const whenTrue = evaluate(node.whenTrue, context, state);
    const whenFalse = evaluate(node.whenFalse, context, state);

    // A dead branch cannot supply a value, but it may not hold unapproved text.
    if (truth !== null) return truth ? [...whenTrue, ...problemsOf(whenFalse)] : [...whenFalse, ...problemsOf(whenTrue)];

    const both = [...whenTrue, ...whenFalse];

    return guard(both, guards(node.condition, both, context, state));
  }

  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;

    if (operator === ts.SyntaxKind.PlusToken) return [rejected("string-concatenation")];
    if (operator === ts.SyntaxKind.CommaToken) return evaluate(node.right, context, state);

    if (operator === ts.SyntaxKind.QuestionQuestionToken || operator === ts.SyntaxKind.BarBarToken) {
      const left = evaluate(node.left, context, state);
      const right = evaluate(node.right, context, state);
      const present = left.filter((o) => o.kind !== "absent");
      const mayFallThrough = left.length !== present.length || left.some((o) => o.kind === "forwarded" || o.kind === "parameter");

      return mayFallThrough ? [...present, ...guard(right, left.some((o) => o.kind === "forwarded"))] : [...left, ...problemsOf(right)];
    }

    if (operator === ts.SyntaxKind.AmpersandAmpersandToken) {
      const right = evaluate(node.right, context, state);

      if (literalTruth(node.left) === false) return [ABSENT, ...problemsOf(right)];
      if (literalTruth(node.left) === true) return right;

      return [...right, { ...ABSENT, guarded: guards(node.left, right, context, state) }];
    }

    return [rejected("unsupported-expression")];
  }

  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const key = ts.isPropertyAccessExpression(node) ? node.name.text : literalKey(unwrap(node.argumentExpression));

    return evaluate(node.expression, context, state).flatMap((value) => member(value, key, state));
  }

  if (ts.isCallExpression(node)) {
    return evaluate(node.expression, context, state).flatMap((callee) => {
      if (callee.kind === "builder") return build(callee.name, node, context, state);
      if (callee.kind === "keyFor") return [{ kind: "key" }];
      if (callee.kind === "function") return follow(callee, node, context, state);

      return [rejected("unapproved-helper")];
    });
  }

  return [rejected("unsupported-expression")];
}

// What an id attribute can be:
//   present    always an approved identifier
//   optional   approved, absent only when a forwarded scope or prefix is absent
//   partial    approved on some paths, absent on others for an unrelated reason
//   absent     never an identifier
//   rejected   some path has an unapproved or untraceable origin
function judge(expression, prop, resolver) {
  const values = evaluate(expression, { arguments: new Map() }, { resolver, seen: new Set() })
    .map(asIdentifier)
    .map((outcome) => inRole(outcome, prop));
  const rule = values.find((o) => o.kind === "rejected")?.rule ?? null;
  const absent = values.filter((o) => o.kind === "absent");
  let presence = "present";

  if (values.length > 0 && absent.length === values.length) presence = "absent";
  else if (rule) presence = "rejected";
  else if (absent.some((o) => !o.guarded)) presence = "partial";
  else if (absent.length > 0 || values.some((o) => o.kind === "forwarded")) presence = "optional";

  // A wired id and a fixed part of a scope are placements; bases and row ids are not.
  const placed = values.flatMap((o) => (o.kind === "registry" && o.path[0] === "uiIds" ? [o.path.join(".")] : (o.ids ?? [])));
  const scopes = values.filter((o) => o.kind === "registry" && o.path[0] === "uiScopes").map((o) => o.path.join("."));

  return { presence, rule, placed: [...new Set(placed)], scopes: [...new Set(scopes)] };
}

// The imported component(s) an element may be. Follows renamed and namespace
// imports, const aliases, destructuring, conditions and memo(). Empty when the
// element is not (traceably) imported.
function componentsOf(expression, resolver, seen = new Set()) {
  const node = unwrap(expression);
  const pick = (found, key) => found.flatMap((o) => (o.name === "*" && key ? [{ ...o, name: key }] : []));

  if (ts.isIdentifier(node)) {
    const binding = resolver.lookup(node.text, node);

    if (!binding || seen.has(binding)) return [];
    if (binding.kind === "import") return [{ module: modulePath(binding.from, resolver.fileName), name: binding.imported }];
    if (binding.kind !== "const" || !binding.initializer) return [];

    return binding.path.reduce(pick, componentsOf(binding.initializer, resolver, new Set(seen).add(binding)));
  }

  if (ts.isPropertyAccessExpression(node)) return pick(componentsOf(node.expression, resolver, seen), node.name.text);
  if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse].flatMap((branch) => componentsOf(branch, resolver, seen));
  if (ts.isBinaryExpression(node)) return [node.left, node.right].flatMap((side) => componentsOf(side, resolver, seen));
  if (ts.isCallExpression(node) && node.arguments[0] && /(^|\.)memo$/.test(node.expression.getText())) return componentsOf(node.arguments[0], resolver, seen);

  return [];
}

const fromLibrary = (component) => component.module === LIBRARY_MODULE || component.module.startsWith(`${LIBRARY_MODULE}/`);

const position = (file, node) => {
  const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));

  return { line: line + 1, column: character + 1 };
};

const normalize = (text) => text.replace(/\s+/g, " ").trim();

function shortHash(text) {
  let hash = 2166136261;

  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  }

  return (hash >>> 0).toString(16).padStart(8, "0");
}

function enclosingName(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isFunctionDeclaration(current) && current.name) return current.name.text;
    if (ts.isVariableDeclaration(current) && ts.isIdentifier(current.name) && current.initializer && ts.isFunctionLike(current.initializer)) {
      return current.name.text;
    }
  }

  return "<module>";
}

// A press handler that only stops an event from reaching the backdrop: decorative.
function onlyStopsPropagation(expression) {
  const node = unwrap(expression);

  if (!node || !ts.isFunctionLike(node) || !node.body) return false;

  const statements = ts.isBlock(node.body) ? node.body.statements.map((s) => (ts.isExpressionStatement(s) ? s.expression : s)) : [node.body];

  return (
    statements.length > 0 &&
    statements.every((s) => ts.isCallExpression(s) && ts.isPropertyAccessExpression(s.expression) && s.expression.name.text === "stopPropagation")
  );
}

// One parse and one walk per file:
//   hits        unapproved identifier values (rule and position only)
//   controls    interactive elements, with whether each always has its identifier
//   placements  wired registry ids assigned to a JSX element
// `allowRawLiterals` is true only for files of src/ui, where the registry lives.
export function analyzeSource(source, fileName = "source.tsx", { allowRawLiterals = false } = {}) {
  const file = parse(source, fileName);
  const resolver = createResolver(file);
  const found = new Map();
  const controls = [];
  const placements = [];
  const imports = new Map();
  const report = (node, prop, rule) => {
    const at = position(file, node);
    const key = `${at.line}:${at.column}`;

    if (!found.has(key)) found.set(key, { prop, rule, ...at });
  };
  // Each id expression is judged once, however many checks ask about it.
  const verdicts = new Map();
  // An expression node sits under one prop, so the node alone is a safe cache key.
  const judged = (expression, prop) => {
    if (!verdicts.has(expression)) verdicts.set(expression, judge(expression, prop, resolver));

    return verdicts.get(expression);
  };
  const check = (expression, prop) => {
    const result = judged(expression, prop);

    if (result.rule) report(expression, prop, result.rule);

    return result;
  };

  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) && statement.importClause?.namedBindings && ts.isNamedImports(statement.importClause.namedBindings)) {
      for (const element of statement.importClause.namedBindings.elements) {
        imports.set(element.name.text, (element.propertyName ?? element.name).text);
      }
    }
  }

  // The library components an element may be, with what they require.
  const libraryOf = (node) => componentsOf(node.tagName, resolver).filter((c) => fromLibrary(c) && Object.hasOwn(LIBRARY, c.name)).map((c) => ({ name: c.name, ...LIBRARY[c.name] }));

  // Placements made by one element: its id attributes, the objects spread into it
  // and the ids a library component builds from its scope.
  const elementPlacements = (node) => {
    const placed = new Set();
    const add = (expression, prop) => judged(expression, prop).placed.forEach((id) => placed.add(id));

    for (const attribute of node.attributes.properties) {
      if (ts.isJsxAttribute(attribute) && ID_PROPS.has(attribute.name.getText(file))) {
        const value = attribute.initializer;

        if (value && ts.isJsxExpression(value) && value.expression) add(value.expression, attribute.name.getText(file));
      } else if (ts.isJsxSpreadAttribute(attribute)) {
        const state = { resolver, seen: new Set() };
        const context = { arguments: new Map() };

        for (const spread of evaluate(attribute.expression, context, state)) {
          if (spread.kind !== "object") continue;

          for (const property of spread.node.properties) {
            const prop = property.name ? literalKey(property.name) : null;

            if (ID_PROPS.has(prop)) add(ts.isPropertyAssignment(property) ? property.initializer : property.name, prop);
          }
        }
      }
    }

    const written = new Map(node.attributes.properties.filter(ts.isJsxAttribute).map((a) => [a.name.getText(file), a.initializer]));
    const scope = written.get("testIDScope");

    if (scope && ts.isJsxExpression(scope) && scope.expression) {
      for (const { parts = {} } of libraryOf(node)) {
        for (const [part, needs] of Object.entries(parts)) {
          if (needs === true || written.has(needs)) judged(scope.expression, "testIDScope").scopes.forEach((path) => placed.add(`${path}.${part}`));
        }
      }
    }

    for (const id of placed) placements.push({ id, ...position(file, node) });
  };

  visit(file, (node) => {
    if (ts.isJsxAttribute(node) && ID_PROPS.has(node.name.getText(file))) {
      const prop = node.name.getText(file);
      const value = node.initializer;
      const expression = value && ts.isJsxExpression(value) ? value.expression : value;

      if (expression) check(expression, prop);
      else report(node, prop, "unsupported-expression");
    }

    // { testID: x } or { testID } in an object that may be spread into an element.
    if (ts.isPropertyAssignment(node) && ID_PROPS.has(literalKey(node.name))) check(node.initializer, literalKey(node.name));
    if (ts.isShorthandPropertyAssignment(node) && ID_PROPS.has(node.name.text)) check(node.name, node.name.text);

    // props.testID = x
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && ID_PROPS.has(node.left.name.text)) {
      check(node.right, node.left.name.text);
    }

    // An identifier written by hand anywhere else, to be passed around indirectly.
    if (!allowRawLiterals && (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) && node.text.startsWith("vf.")) {
      report(node, "string", "raw-id-literal");
    }

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      elementPlacements(node);
      addControl(node);
    }
  });

  // A function declaration, so the walk above can call it.
  function addControl(node) {
    const written = node.tagName.getText(file);
    // import { Pressable as P } ... <P> ; const P = Pressable ... <P> ; <Animated.View>
    const names = componentsOf(node.tagName, resolver).map((c) => c.name).filter((name) => name !== "default" && name !== "*");
    const tag = names.find((name) => ALWAYS.has(name) || WHEN_PRESSABLE.has(name) || WRAPPERS[name]) ?? names[0] ?? written.split(".").pop();
    const attributes = new Map();
    let spread = false;

    for (const attribute of node.attributes.properties) {
      if (ts.isJsxSpreadAttribute(attribute)) {
        spread = true;
        continue;
      }

      const value = attribute.initializer;

      attributes.set(attribute.name.getText(file), value && ts.isJsxExpression(value) ? value.expression : value);
    }

    const handler = HANDLERS.find((name) => attributes.has(name));
    const library = libraryOf(node);
    let idProps = ["testID"];
    let interactive = false;

    // <Link asChild><Pressable/></Link>: Link hands the press handler to the child,
    // so the child is the control even though no handler is written on it.
    const element = ts.isJsxOpeningElement(node) ? node.parent : node;
    const parent = element.parent;
    const linkChild =
      parent !== undefined &&
      ts.isJsxElement(parent) &&
      (imports.get(parent.openingElement.tagName.getText(file)) ?? parent.openingElement.tagName.getText(file)) === "Link" &&
      parent.openingElement.attributes.properties.some((a) => ts.isJsxAttribute(a) && a.name.getText(file) === "asChild");

    if (ALWAYS.has(tag) || linkChild) {
      interactive = true;
    } else if (tag === "Link") {
      // With asChild the child element is the control and is checked itself.
      interactive = !attributes.has("asChild");
    } else if (library.length > 0) {
      const required = library.filter(({ when }) => !when || spread || when.some((name) => attributes.has(name))).flatMap(({ ids }) => ids);

      interactive = required.length > 0;
      idProps = [...new Set(required)];
    } else if (WRAPPERS[tag]) {
      interactive = true;
      idProps = [WRAPPERS[tag]];
    } else if (WHEN_PRESSABLE.has(tag)) {
      // Text is a control only with an explicit handler; a touchable with nothing
      // but a spread might receive one, so it is treated as a control.
      interactive = handler !== undefined || (spread && tag !== "Text");
      if (handler && !attributes.has("onLongPress") && onlyStopsPropagation(attributes.get(handler))) interactive = false;
    }

    if (!interactive) return;

    // A bare attribute is reported as a hit; an id that is not there on every
    // unrelated path ("partial") does not count as having one.
    const presenceOf = (name) => (!attributes.has(name) ? "absent" : attributes.get(name) ? judged(attributes.get(name), name).presence : "rejected");
    const isMissing = (name) => ["absent", "partial"].includes(presenceOf(name));
    // With several required props the first missing one is reported.
    const idProp = idProps.find(isMissing) ?? idProps[0];
    const presence = presenceOf(idProp);
    const hasId = !isMissing(idProp);
    const named = SIGNATURE_PROPS.find((name) => attributes.get(name));
    let signature = named ? `${named}=${normalize(attributes.get(named).getText(file))}` : "";

    if (linkChild && !signature) {
      const href = parent.openingElement.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText(file) === "href");

      signature = href ? normalize(href.getText(file)) : "";
    }

    if (signature.length > 100) signature = `${signature.slice(0, 90)}…#${shortHash(signature)}`;

    // An alias is reported by the name of the component that lacks the prop.
    const reported = library.find(({ ids }) => ids.includes(idProp))?.name ?? tag;

    controls.push({ component: enclosingName(node), element: reported, idProp, signature, hasId, presence, ...position(file, node) });
  }

  return { hits: [...found.values()].sort((a, b) => a.line - b.line || a.column - b.column), controls, placements };
}

export const findRawTestIds = (source, fileName, options) => analyzeSource(source, fileName, options).hits;

export const findControls = (source, fileName) => analyzeSource(source, fileName).controls;

export const controlKey = (path, control) => [path, control.component, control.element, control.signature].join(" | ");

// Compares the controls without an id against the reviewed legacy baseline.
// added: more such controls than the baseline allows (fatal).
// stale: baseline entries that are no longer needed (reported; tighten the file).
export function compareWithBaseline(missing, baseline) {
  const current = new Map();

  for (const item of missing) {
    const list = current.get(item.key) ?? [];

    list.push(item);
    current.set(item.key, list);
  }

  const allowed = new Map(baseline.map((entry) => [entry.key, entry.count]));
  const added = [...current].flatMap(([key, items]) =>
    items.length > (allowed.get(key) ?? 0) ? [{ key, allowed: allowed.get(key) ?? 0, items }] : [],
  );
  const stale = baseline.flatMap((entry) => {
    const now = current.get(entry.key)?.length ?? 0;

    return now < entry.count ? [{ key: entry.key, unused: entry.count - now }] : [];
  });

  return { added, stale };
}

// Raw colour literals in a source file (outside comments).
export function findHexColors(source) {
  return [...source.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/#[0-9A-Fa-f]{6}\b/g)].map((m) => m[0]);
}
