// The component library rendered over a MOCKED React Native. These tests prove
// logic, props, callbacks and what a component exposes to accessibility. They do
// not prove native layout, gestures, focus movement or screen-reader speech.
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { createElement as h, createRef, type ReactElement } from "react";

import { registerComponentLoader } from "../component-testing/register.ts";
import { act, allText, byTestID, exposed, hosts, one, press, render, rn, settle, textOf, type, type Renderer } from "../component-testing/render.ts";
import { goalWidgetView, spendingWidgetView } from "../finance/widget-presentation.ts";
import { presentMoney } from "../finance/money-presentation.ts";
import { presentProgress } from "../finance/progress-presentation.ts";
import { uiScopes } from "../test-ids.ts";
import { sessionInstanceKeys } from "../testing/session-instance-keys.ts";

registerComponentLoader();

const ui = await import("./index.ts");
const {
  AmountField, AppIcon, AppText, BottomSheet, Button, ConfirmDialog, EmptyState, ErrorState, FinancialWidget, GraphiteProvider, IconButton,
  LoadingState, MoneyText, ProgressBar, SelectField, StatusBadge, SuccessMessage, TextField, createGraphiteEnvironment, textVariants,
  useReduceMotion,
} = ui;

const en = createGraphiteEnvironment("en");
const scope = uiScopes.gallery.goalWidget;
const noop = () => {};
const inProvider = (element: ReactElement, props: { language?: string; region?: string; hideAmounts?: boolean } = {}) =>
  h(GraphiteProvider, { ...props, children: element });
const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : ((style as Record<string, unknown>) ?? {});
const pressables = (renderer: Renderer) => hosts(renderer, "rn-Pressable");
const byLabel = (renderer: Renderer, label: string) => pressables(renderer).filter((node) => node.props.accessibilityLabel === label);

beforeEach(() => {
  const mock = rn();

  mock.reduceMotion = false;
  mock.listeners.clear();
  mock.announcements.splice(0);
  mock.focused.splice(0);
});

describe("AppText and AppIcon", () => {
  it("renders every variant with system font scaling left on", async () => {
    const renderer = await render(h("x", null, textVariants.map((variant) => h(AppText, { key: variant, variant, children: variant }))));

    assert.equal(hosts(renderer, "rn-Text").length, textVariants.length);

    for (const node of hosts(renderer, "rn-Text")) {
      assert.notEqual(node.props.allowFontScaling, false);
      assert.ok(flat(node.props.style).fontSize, textOf(node));
      assert.equal(flat(node.props.style).height, undefined);
    }
  });

  it("keeps money of every size on one shrinking line", async () => {
    for (const size of ["small", "medium", "large", "display"] as const) {
      const renderer = await render(h(MoneyText, { money: presentMoney({ amount: "9999999999.99", currency: "EUR" }, en.translator, en.format), size }));
      const [text] = hosts(renderer, "rn-Text");

      assert.equal(text.props.numberOfLines, 1, size);
      assert.equal(text.props.adjustsFontSizeToFit, true, size);
      await act(async () => renderer.unmount());
    }
  });

  it("marks titles as headers and never truncates an amount", async () => {
    const renderer = await render(
      h("x", null,
        h(AppText, { variant: "sectionTitle", numberOfLines: 1, children: "Title" }),
        h(AppText, { variant: "financialAmount", numberOfLines: 1, ellipsizeMode: "tail", children: "9999999999.99" }),
      ),
    );
    const [title, amount] = hosts(renderer, "rn-Text");

    assert.equal(title.props.accessibilityRole, "header");
    assert.equal(title.props.numberOfLines, 1);
    // One line that shrinks: no caller can ask for a cut-off amount.
    assert.equal(amount.props.numberOfLines, 1);
    assert.equal(amount.props.adjustsFontSizeToFit, true);
    assert.equal(amount.props.minimumFontScale, undefined);
    assert.equal(amount.props.ellipsizeMode, undefined);
    assert.equal(amount.props.ellipsizeMode, undefined);
    assert.deepEqual(flat(amount.props.style).fontVariant, ["tabular-nums"]);
  });

  it("hides a decorative icon and names a meaningful one", async () => {
    const renderer = await render(h("x", null, h(AppIcon, { name: "goal" }), h(AppIcon, { name: "warning", accessibilityLabel: "Warning" })));
    const [decorative, named] = hosts(renderer, "rn-Ionicons");

    assert.equal(decorative.props.accessibilityElementsHidden, true);
    assert.equal(decorative.props.importantForAccessibility, "no-hide-descendants");
    assert.equal(named.props.accessibilityElementsHidden, false);
    assert.equal(named.props.accessibilityLabel, "Warning");
  });
});

describe("Button and IconButton", () => {
  it("presses once per tap and forwards its test id", async () => {
    let presses = 0;
    const renderer = await render(h(Button, { label: "Save", onPress: () => { presses += 1; }, testID: "vf.gallery.buttons.primary" }));
    const button = one(renderer, "vf.gallery.buttons.primary");

    await press(button);
    assert.equal(presses, 1);
    assert.equal(button.props.accessibilityRole, "button");
    assert.equal(button.props.accessibilityLabel, "Save");
  });

  it("ignores presses while disabled or loading, and stays named while loading", async () => {
    for (const state of [{ disabled: true }, { loading: true }]) {
      let presses = 0;
      const renderer = await render(h(Button, { label: "Save", onPress: () => { presses += 1; }, ...state }));
      const [button] = pressables(renderer);

      await press(button);
      assert.equal(presses, 0);
      assert.equal(button.props.disabled, true);
      assert.deepEqual(button.props.accessibilityState, { disabled: true, busy: "loading" in state });
      assert.equal(button.props.accessibilityLabel, "Save");
      assert.equal(hosts(renderer, "rn-ActivityIndicator").length, "loading" in state ? 1 : 0);
      // The label stays in the layout, so the button does not change size.
      assert.match(allText(renderer), /Save/);
    }
  });

  it("declares a 48-point target for every variant and size", async () => {
    for (const variant of ["primary", "secondary", "tertiary", "destructive"] as const) {
      for (const compact of [false, true]) {
        const renderer = await render(h(Button, { label: "x", onPress: noop, variant, compact }));

        assert.ok((flat(pressables(renderer)[0].props.style).minHeight as number) >= 48);
      }
    }

    const icon = await render(h(IconButton, { icon: "more", accessibilityLabel: "More", onPress: noop }));

    assert.equal(flat(pressables(icon)[0].props.style).width, 48);
    assert.equal(flat(pressables(icon)[0].props.style).height, 48);
  });

  it("speaks an unread count and blocks a disabled icon button", async () => {
    let presses = 0;
    const renderer = await render(
      h("x", null,
        h(IconButton, { icon: "notifications", accessibilityLabel: "Notifications", unreadCount: 120, onPress: noop }),
        h(IconButton, { icon: "profile", accessibilityLabel: "Profile", disabled: true, onPress: () => { presses += 1; } }),
      ),
    );
    const [badged, disabled] = pressables(renderer);

    assert.equal(badged.props.accessibilityLabel, "Notifications, 120 unread");
    assert.match(allText(renderer), /99\+/);
    await press(disabled);
    assert.equal(presses, 0);
  });
});

describe("TextField", () => {
  it("is controlled, forwards ref and test id and names itself by its label", async () => {
    const typed: string[] = [];
    const ref = createRef<never>();
    const renderer = await render(h(TextField, { label: "Title", value: "a", onChangeText: (text) => typed.push(text), required: true, testID: "vf.gallery.fields.plain", ref }));
    const input = one(renderer, "vf.gallery.fields.plain");

    assert.equal(input.props.value, "a");
    assert.equal(input.props.accessibilityLabel, "Title, required");
    assert.ok(ref.current);
    await type(input, "ab");
    assert.deepEqual(typed, ["ab"]);
    assert.match(allText(renderer), /Title \*/);
  });

  it("announces an error and offers it as the hint", async () => {
    const renderer = await render(h(TextField, { label: "Title", value: "", onChangeText: noop, helper: "Help", error: "Title is required." }));
    const [input] = hosts(renderer, "rn-TextInput");

    assert.equal(input.props.accessibilityHint, "Title is required.");
    assert.deepEqual(rn().announcements, ["Title is required."]);
    assert.doesNotMatch(allText(renderer), /Help/);
  });

  it("is not editable when disabled or read only", async () => {
    for (const state of [{ disabled: true }, { readOnly: true }]) {
      const renderer = await render(h(TextField, { label: "Title", value: "x", onChangeText: noop, ...state }));

      assert.equal(hosts(renderer, "rn-TextInput")[0].props.editable, false);
    }
  });
});

describe("AmountField", () => {
  const field = (value: string, props: Record<string, unknown> = {}) =>
    h(AmountField, { label: "Amount", currency: "EUR", value, onChangeText: noop, testID: "vf.gallery.amount.value", testIDScope: uiScopes.gallery.amountClear, ...props } as Parameters<typeof AmountField>[0]);
  const clearId = "vf.gallery.amount_actions.clear";
  const errorText = (renderer: Renderer) => hosts(renderer, "rn-TextInput")[0].props.accessibilityHint as string | undefined;

  it("passes typed and pasted text through unchanged", async () => {
    const seen: string[] = [];
    const renderer = await render(field("", { onChangeText: (text: string) => seen.push(text) }));
    const input = one(renderer, "vf.gallery.amount.value");

    for (const text of ["0", "0.01", "1000,50", "12,", " 1,000.50 € ", "99999999999999999999.999"]) await type(input, text);

    assert.deepEqual(seen, ["0", "0.01", "1000,50", "12,", " 1,000.50 € ", "99999999999999999999.999"]);
    assert.equal(input.props.maxLength, undefined);
    assert.equal(input.props.inputMode, "decimal");
    assert.equal(input.props.accessibilityLabel, "Amount, EUR");
  });

  it("accepts valid amounts silently and explains the rest", async () => {
    for (const value of ["", "0", "0.01", "1", "100", "1000.50", "1000,50"]) {
      assert.equal(errorText(await render(field(value))), undefined, value);
    }

    const cases: [string, RegExp][] = [
      ["1,000.50", /one decimal separator/],
      ["1,000", /one decimal separator/],
      ["1.005", /one decimal separator/],
      ["0.005", /at most 2 decimal places/],
      ["12345678901", /too large/],
      ["abc", /Enter a number/],
      ["-5", /Enter a number/],
    ];

    for (const [value, message] of cases) assert.match(errorText(await render(field(value))) ?? "", message, value);
  });

  it("reports an unfinished decimal only after the field is left", async () => {
    const renderer = await render(field("12,"));
    const input = one(renderer, "vf.gallery.amount.value");

    assert.equal(errorText(renderer), undefined);
    await act(async () => input.props.onBlur({}));
    assert.match(errorText(renderer) ?? "", /Finish the amount/);
    await act(async () => input.props.onFocus({}));
    assert.equal(errorText(renderer), undefined);
  });

  it("shows the caller's error instead of its own", async () => {
    assert.equal(errorText(await render(field("abc", { error: "Server says no." }))), "Server says no.");
  });

  it("uses the region's decimal separator, not the currency's", async () => {
    for (const [language, placeholder] of [["en", "12.50"], ["de", "12,50"], ["uk", "12,50"], ["ru", "12,50"]]) {
      const renderer = await render(inProvider(field(""), { language }));

      assert.equal(hosts(renderer, "rn-TextInput")[0].props.placeholder, placeholder, language);
      assert.match(allText(renderer), /EUR/);
    }
  });

  it("clears with its own button, which is absent when there is nothing to clear", async () => {
    const seen: string[] = [];
    const renderer = await render(field("5", { onChangeText: (text: string) => seen.push(text) }));

    await press(one(renderer, clearId));
    assert.deepEqual(seen, [""]);
    assert.equal(byTestID(await render(field("")), clearId).length, 0);
    assert.equal(byTestID(await render(field("5", { readOnly: true })), clearId).length, 0);
  });
});

describe("SelectField", () => {
  const options = [
    { key: "synthetic-category-1", label: "Groceries" },
    { key: "synthetic-category-2", label: "Transport" },
  ];
  const select = (props: Record<string, unknown> = {}) =>
    h(SelectField, { label: "Category", value: null, options, onChange: noop, testIDScope: uiScopes.gallery.selectCategory, ...props } as Parameters<typeof SelectField>[0]);
  const open = "vf.gallery.select_category.open";
  const optionId = (key: string) => `vf.gallery.select_category.option.${sessionInstanceKeys.keyFor("select_option", key, uiScopes.gallery.selectCategory)}`;

  it("opens, selects by stable key and closes", async () => {
    const chosen: string[] = [];
    const renderer = await render(select({ onChange: (key: string) => chosen.push(key) }));

    assert.equal(byTestID(renderer, optionId(options[0].key)).length, 0);
    assert.deepEqual(one(renderer, open).props.accessibilityValue, { text: "Select" });
    await press(one(renderer, open));
    await press(one(renderer, optionId(options[1].key)));
    assert.deepEqual(chosen, ["synthetic-category-2"]);
    assert.equal(hosts(renderer, "rn-Modal").length, 0);
  });

  it("closes without changing anything and marks the current choice", async () => {
    const chosen: string[] = [];
    const renderer = await render(select({ value: "synthetic-category-2", onChange: (key: string) => chosen.push(key) }));

    await press(one(renderer, open));
    assert.deepEqual(one(renderer, optionId("synthetic-category-2")).props.accessibilityState, { selected: true });
    assert.deepEqual(one(renderer, optionId("synthetic-category-1")).props.accessibilityState, { selected: false });
    await press(one(renderer, "vf.gallery.select_category.close"));
    assert.deepEqual(chosen, []);
    assert.equal(hosts(renderer, "rn-Modal").length, 0);
  });

  it("never puts an option's key or position in an automation id", async () => {
    const renderer = await render(select());

    await press(one(renderer, open));
    const ids = hosts(renderer).map((node) => String(node.props.testID ?? "")).join(" ");

    assert.doesNotMatch(ids, /synthetic-category|\.option\.\d/);
    assert.equal(new Set(ids.match(/option\.k[0-9a-z]+/g)).size, 2);
  });

  it("handles disabled, loading and empty lists", async () => {
    const disabled = await render(select({ disabled: true }));

    await press(one(disabled, open));
    assert.equal(hosts(disabled, "rn-Modal").length, 0);

    for (const [props, message] of [[{ loading: true }, /Loading/], [{ options: [] }, /No options/]] as const) {
      const renderer = await render(select(props));

      await press(one(renderer, open));
      assert.match(allText(renderer), message);
    }
  });
});

describe("MoneyText, StatusBadge and ProgressBar", () => {
  const money = (amount: string | null, extra: Record<string, unknown> = {}) =>
    presentMoney({ amount, currency: "EUR", ...extra }, en.translator, en.format);
  const progress = (percent: string | null, status: "normal" | "warning" | "exceeded" = "normal") =>
    presentProgress({ percent, status }, en.translator, en.format);
  const fillWidth = (renderer: Renderer) =>
    hosts(renderer, "rn-View").map((node) => flat(node.props.style).width).find((width) => typeof width === "string" && width.endsWith("%"));

  it("shows what the presenter produced and never turns a missing value into zero", async () => {
    for (const [amount, text] of [["1234.5", "1,234.5 EUR"], ["0.00", "0.00 EUR"], ["-7.00", "7.00 EUR"], [null, "—"]] as const) {
      const renderer = await render(h(MoneyText, { money: money(amount) }));
      const shown = allText(renderer).replace(/\u00A0/g, " ");

      assert.ok(shown.endsWith(text), `${amount}: ${shown}`);
    }
  });

  it("hides the amount and its colour in privacy mode even if the caller did not ask", async () => {
    const renderer = await render(inProvider(h(MoneyText, { money: money("24500.00"), tone: "exceeded" }), { hideAmounts: true }));
    const plain = await render(h(MoneyText, { money: money("24500.00"), tone: "neutral" }));

    assert.doesNotMatch(exposed(renderer), /\d/);
    assert.match(exposed(renderer), /Amount hidden/);
    assert.equal(flat(hosts(renderer, "rn-Text")[0].props.style).color, flat(hosts(plain, "rn-Text")[0].props.style).color);
  });

  it("puts a status in words with an icon", async () => {
    for (const tone of ["neutral", "positive", "warning", "negative", "informational"] as const) {
      const renderer = await render(h(StatusBadge, { tone, label: "Überschrittenes Haushaltsbudget" }));

      assert.equal(hosts(renderer, "rn-Ionicons").length, 1);
      assert.match(allText(renderer), /Überschrittenes/);
    }
  });

  it("paints 0-100 and keeps the real number above it", async () => {
    for (const [percent, width] of [["0", "0%"], ["1", "1%"], ["25.00", "25%"], ["50", "50%"], ["75", "75%"], ["99", "99%"], ["100", "100%"], ["125.00", "100%"]]) {
      const renderer = await render(h(ProgressBar, { progress: progress(percent), label: "Goal" }));
      const bar = hosts(renderer, "rn-View").find((node) => node.props.accessibilityRole === "progressbar");

      assert.equal(fillWidth(renderer), width, percent);
      assert.ok(bar?.props.accessibilityValue.text.startsWith(percent), percent);
      assert.match(allText(renderer), new RegExp(`^${percent.replace(".", "\\.")}%`));
    }
  });

  it("says over budget in words and has nothing to paint without data", async () => {
    const over = await render(h(ProgressBar, { progress: progress("125.00", "exceeded"), label: "Budget" }));

    assert.match(allText(over), /125\.00%[\s\S]*Over budget/);

    const none = await render(h(ProgressBar, { progress: progress(null), label: "Budget" }));

    assert.equal(fillWidth(none), undefined);
    assert.match(allText(none), /—/);
  });

  it("reveals neither percentage nor status in privacy mode", async () => {
    const renderer = await render(inProvider(h(ProgressBar, { progress: progress("125.00", "exceeded"), label: "Budget" }), { hideAmounts: true }));

    assert.equal(fillWidth(renderer), undefined);
    assert.doesNotMatch(exposed(renderer), /\d|Over budget/);
    assert.match(exposed(renderer), /Progress hidden/);
  });
});

describe("FinancialWidget", () => {
  const goal = (environment = en, hidden = false) =>
    goalWidgetView(
      { currency: "EUR", saved: "24500.00", target: "80000.00", remaining: "55500.00", monthlyContribution: "1200.00", percent: "30.62" },
      { translator: environment.translator, format: environment.format, hidden },
    );
  const spending = (hidden = false) =>
    spendingWidgetView({ currency: "EUR", spent: "620.00", budget: "500.00", remaining: "0.00", percent: "124.00", status: "exceeded" }, { translator: en.translator, hidden });
  const ids = ["details", "assistant", "more"].map((part) => `${scope}.${part}`);

  it("keeps three independent targets with their own ids and names", async () => {
    const opened: string[] = [];
    const renderer = await render(
      h(FinancialWidget, {
        title: "Own apartment", icon: "goal", view: goal(), testIDScope: scope,
        onOpenDetails: () => opened.push("details"), onOpenAssistant: () => opened.push("assistant"), onOpenMore: () => opened.push("more"),
      }),
    );

    for (const id of ids) await press(one(renderer, id));

    assert.deepEqual(opened, ["details", "assistant", "more"]);
    assert.equal(one(renderer, ids[0]).props.accessibilityLabel, "Details: Own apartment");
    // No pressable contains another one.
    for (const node of pressables(renderer)) {
      assert.equal(node.findAll((child) => child !== node && String(child.type) === "rn-Pressable").length, 0);
    }
  });

  it("shows the backend's figures", async () => {
    const renderer = await render(h(FinancialWidget, { title: "Own apartment", icon: "goal", view: goal(), testIDScope: scope }));
    const text = allText(renderer).replace(/\u00A0/g, " ");

    for (const part of ["24,500.00 EUR", "80,000.00 EUR", "55,500.00 EUR", "1,200.00 EUR", "30.62%"]) assert.ok(text.includes(part), part);
  });

  it("disables an action that has no handler or is switched off", async () => {
    let presses = 0;
    const renderer = await render(
      h(FinancialWidget, {
        title: "x", icon: "goal", view: goal(), testIDScope: scope,
        onOpenDetails: () => { presses += 1; }, disabledActions: { details: true },
      }),
    );

    for (const id of ids) {
      await press(one(renderer, id));
      assert.equal(one(renderer, id).props.disabled, true, id);
    }

    assert.equal(presses, 0);
  });

  it("leaks no amount, percentage or verdict while amounts are hidden", async () => {
    for (const view of [goal(), spending()]) {
      // The view was built WITHOUT the hidden flag: the provider alone must be enough.
      const renderer = await render(
        inProvider(h(FinancialWidget, { title: "Widget", icon: "budget", view, testIDScope: scope, onOpenDetails: noop }), { hideAmounts: true }),
      );
      const shown = exposed(renderer).split("\n").filter((line) => !/^vf\./.test(line)).join("\n");

      assert.doesNotMatch(shown, /24|80|55|1,2|620|500|120|30\.|124|Over budget|Goal reached/);
      assert.equal(hosts(renderer, "rn-View").some((node) => String(flat(node.props.style).width ?? "").endsWith("%")), false);
    }

    assert.equal(spending(true).status, undefined);
    assert.doesNotMatch(JSON.stringify([goal(en, true), spending(true)]), /24.?500|80.?000|620|500\.00|124/);
  });

  it("states over budget in words", async () => {
    const renderer = await render(h(FinancialWidget, { title: "Groceries", icon: "budget", view: spending(), testIDScope: scope }));

    assert.equal(allText(renderer).match(/Over budget/g)?.length, 1);
    assert.match(allText(renderer), /124\.00%/);
  });

  it("shows loading, error with retry, and no-data states", async () => {
    const loading = await render(h(FinancialWidget, { title: "x", icon: "goal", state: "loading", testIDScope: scope }));

    assert.equal(byTestID(loading, `${scope}.loading`).length, 1);

    let retries = 0;
    const failed = await render(h(FinancialWidget, { title: "x", icon: "goal", state: "error", testIDScope: scope, onRetry: () => { retries += 1; } }));

    await press(one(failed, `${scope}.retry`));
    assert.equal(retries, 1);
    assert.match(allText(await render(h(FinancialWidget, { title: "x", icon: "goal", state: "empty", testIDScope: scope }))), /No data yet/);
  });

  it("changes words with the language while its ids stay the same", async () => {
    const found: string[][] = [];

    for (const language of ["en", "de", "uk", "ru"]) {
      const environment = createGraphiteEnvironment(language);
      const renderer = await render(
        inProvider(h(FinancialWidget, { title: "T", icon: "goal", view: goal(environment), testIDScope: scope, onOpenDetails: noop }), { language }),
      );

      found.push(hosts(renderer).map((node) => node.props.testID as string).filter(Boolean));
    }

    for (const other of found.slice(1)) assert.deepEqual(other, found[0]);
    const german = createGraphiteEnvironment("de");
    const renderer = await render(inProvider(h(FinancialWidget, { title: "T", icon: "goal", view: goal(german), testIDScope: scope }), { language: "de" }));

    assert.match(allText(renderer), /Gespart|Ziel/);
    assert.match(allText(renderer).replace(/\u00A0/g, " "), /24\.500,00 EUR/);
  });
});

describe("Loading, empty, error and success", () => {
  it("names the loading state and drops the spinner under reduced motion", async () => {
    rn().reduceMotion = true;
    const renderer = await render(h(LoadingState, { testIDScope: uiScopes.gallery.loading }));

    await settle();
    assert.equal(hosts(renderer, "rn-ActivityIndicator").length, 0);
    assert.equal(one(renderer, "vf.gallery.loading.loading").props.accessibilityLabel, "Loading…");
  });

  it("offers the empty state's actions", async () => {
    const done: string[] = [];
    const renderer = await render(
      h(EmptyState, {
        icon: "expense", title: "No expenses yet", testIDScope: uiScopes.gallery.empty,
        action: { label: "Add", onPress: () => done.push("add") }, secondaryAction: { label: "Import", onPress: () => done.push("import") },
      }),
    );

    await press(one(renderer, "vf.gallery.empty.action"));
    await press(one(renderer, "vf.gallery.empty.secondary"));
    assert.deepEqual(done, ["add", "import"]);
  });

  it("announces an error and blocks a second retry while retrying", async () => {
    let retries = 0;
    const renderer = await render(h(ErrorState, { message: "Try again later.", retrying: true, onRetry: () => { retries += 1; }, testIDScope: uiScopes.gallery.error }));

    await press(one(renderer, "vf.gallery.error.retry"));
    assert.equal(retries, 0);
    assert.equal(rn().announcements.length, 1);
    assert.match(rn().announcements[0], /Try again later\./);
  });

  it("dismisses success after its duration and not after unmount", async () => {
    let dismissed = 0;
    const element = () => h(SuccessMessage, { message: "Saved", visible: true, duration: 15, onDismiss: () => { dismissed += 1; } });
    const renderer = await render(element());

    await settle(60);
    assert.equal(dismissed, 1);
    assert.deepEqual(rn().announcements, ["Saved"]);

    const gone = await render(element());

    await act(async () => gone.unmount());
    await settle(60);
    assert.equal(dismissed, 1);
    await act(async () => renderer.unmount());
  });

  it("renders nothing while not visible and does not fade under reduced motion", async () => {
    assert.equal(hosts(await render(h(SuccessMessage, { message: "Saved", visible: false, onDismiss: noop }))).length, 0);
    rn().reduceMotion = true;
    await render(h(SuccessMessage, { message: "Saved", visible: true, onDismiss: noop, duration: 5000 }));
    await settle();
    assert.equal(rn().lastAnimation?.duration, 0);
  });
});

describe("BottomSheet and ConfirmDialog", () => {
  const sheetScope = uiScopes.gallery.sheet;
  const dialogScope = uiScopes.gallery.dialog;
  const sheet = (onClose: () => void, props: Record<string, unknown> = {}) =>
    h(BottomSheet, { visible: true, title: "Sheet", onClose, testIDScope: sheetScope, children: h(AppText, { children: "Body" }), ...props } as Parameters<typeof BottomSheet>[0]);

  it("closes by button, backdrop, Android back and the escape gesture", async () => {
    let closed = 0;
    const renderer = await render(sheet(() => { closed += 1; }));

    await press(one(renderer, `${sheetScope}.close`));
    await press(one(renderer, `${sheetScope}.backdrop`));
    await act(async () => hosts(renderer, "rn-Modal")[0].props.onRequestClose());
    await act(async () => one(renderer, `${sheetScope}.sheet`).props.onAccessibilityEscape());
    assert.equal(closed, 4);
    assert.equal(one(renderer, `${sheetScope}.sheet`).props.accessibilityViewIsModal, true);
    assert.equal(one(renderer, `${sheetScope}.backdrop`).props.accessible, false);
  });

  it("keeps the backdrop inert when asked and moves focus to the title on show", async () => {
    let closed = 0;
    const renderer = await render(sheet(() => { closed += 1; }, { dismissOnBackdrop: false }));

    await press(one(renderer, `${sheetScope}.backdrop`));
    assert.equal(closed, 0);
    await act(async () => hosts(renderer, "rn-Modal")[0].props.onShow());
    assert.deepEqual(rn().focused.map((entry) => entry.type), ["focus"]);
  });

  it("does not slide under reduced motion", async () => {
    assert.equal(hosts(await render(sheet(noop)), "rn-Modal")[0].props.animationType, "slide");
    rn().reduceMotion = true;
    const renderer = await render(sheet(noop));

    await settle();
    assert.equal(hosts(renderer, "rn-Modal")[0].props.animationType, "none");
  });

  const dialog = (props: Record<string, unknown>) =>
    h(ConfirmDialog, { visible: true, title: "Delete?", confirmLabel: "Delete", onConfirm: noop, onCancel: noop, testIDScope: dialogScope, ...props } as Parameters<typeof ConfirmDialog>[0]);

  it("confirms once for a double tap and again only after the work ends", async () => {
    let confirmed = 0;
    const onConfirm = () => { confirmed += 1; };
    const renderer = await render(dialog({ onConfirm }));
    const confirm = () => one(renderer, `${dialogScope}.confirm`);
    const handler = confirm().props.onPress;

    await act(async () => { handler(); handler(); });
    await press(confirm());
    assert.equal(confirmed, 1);

    await act(async () => renderer.update(dialog({ onConfirm, loading: true })));
    await press(confirm());
    assert.equal(confirmed, 1);

    await act(async () => renderer.update(dialog({ onConfirm, loading: false })));
    await press(confirm());
    assert.equal(confirmed, 2);
  });

  it("cancels by button and Android back, but not while working or by tapping outside", async () => {
    let cancelled = 0;
    const onCancel = () => { cancelled += 1; };
    const renderer = await render(dialog({ onCancel, destructive: true }));

    await press(one(renderer, `${dialogScope}.cancel`));
    await act(async () => hosts(renderer, "rn-Modal")[0].props.onRequestClose());
    assert.equal(cancelled, 2);
    assert.equal(pressables(renderer).length, 2);
    assert.equal(byLabel(renderer, "Cancel").length, 1);

    await act(async () => renderer.update(dialog({ onCancel, loading: true })));
    await press(one(renderer, `${dialogScope}.cancel`));
    await act(async () => hosts(renderer, "rn-Modal")[0].props.onRequestClose());
    assert.equal(cancelled, 2);
  });
});

describe("useReduceMotion", () => {
  it("reads, follows changes and unsubscribes", async () => {
    let seen: boolean | undefined;
    const Probe = () => {
      seen = useReduceMotion();

      return null;
    };
    const renderer = await render(h(Probe));

    await settle();
    assert.equal(seen, false);
    assert.equal(rn().listeners.size, 1);
    await act(async () => [...rn().listeners][0].listener(true));
    assert.equal(seen, true);
    await act(async () => renderer.unmount());
    assert.equal(rn().listeners.size, 0);
  });
});
