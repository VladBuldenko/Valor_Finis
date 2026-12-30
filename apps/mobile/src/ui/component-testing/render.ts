// Rendering helpers over react-test-renderer and the react-native mock.
import assert from "node:assert/strict";
import type { ReactElement } from "react";
import TestRenderer from "react-test-renderer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// react-test-renderer 19 logs a deprecation notice; everything else is kept. An
// update outside act() means a test looked at an unfinished screen, so it is
// printed AND fails the test file.
const originalConsoleError = console.error;

console.error = (...args: unknown[]) => {
  const message = String(args[0]);

  if (message.includes("react-test-renderer is deprecated")) return;
  if (message.includes("not wrapped in act")) process.exitCode = 1;
  originalConsoleError(...args);
};

export const { act } = TestRenderer;
export type Renderer = TestRenderer.ReactTestRenderer;
export type Node = TestRenderer.ReactTestInstance;

export type RnMock = {
  reduceMotion: boolean;
  listeners: Set<{ name: string; listener: (value: boolean) => void }>;
  announcements: string[];
  focused: { handle: unknown; type: string }[];
  alerts: unknown[][];
  // One entry per closed Modal: run it to play the platform's "dismissed" event.
  dismissals: (() => void)[];
  window: { width: number; height: number; scale: number; fontScale: number };
  lastAnimation?: { toValue: number; duration: number };
};

export const rn = (): RnMock => (globalThis as unknown as { __rn: RnMock }).__rn;

export async function render(element: ReactElement): Promise<Renderer> {
  let renderer: Renderer | null = null;

  await act(async () => {
    renderer = TestRenderer.create(element, { createNodeMock: (node) => ({ hostType: node.type }) });
  });

  assert.ok(renderer);

  return renderer;
}

export const hosts = (renderer: Renderer, type?: string): Node[] =>
  renderer.root.findAll((node) => typeof node.type === "string" && (type === undefined || node.type === type));

export const byTestID = (renderer: Renderer, id: string): Node[] => hosts(renderer).filter((node) => node.props.testID === id);

export function one(renderer: Renderer, id: string): Node {
  const found = byTestID(renderer, id);

  assert.equal(found.length, 1, `expected exactly one host element with testID ${id}, found ${found.length}`);

  return found[0];
}

export const textOf = (node: Node): string => node.children.map((child) => (typeof child === "string" ? child : textOf(child))).join("");

// Every string a user could see or hear: rendered text plus accessibility props.
export function exposed(renderer: Renderer): string {
  return hosts(renderer)
    .flatMap((node) => {
      const { accessibilityLabel, accessibilityHint, accessibilityValue, testID, nativeID, placeholder, value } = node.props;
      const own = node.children.filter((child): child is string => typeof child === "string");

      return [...own, accessibilityLabel, accessibilityHint, accessibilityValue && JSON.stringify(accessibilityValue), testID, nativeID, placeholder, value];
    })
    .filter((part) => part !== undefined && part !== null && part !== "")
    .join("\n");
}

// Props that only lay something out; the same whatever the amount is.
const LAYOUT_PROPS = new Set(["style", "pressedStyle", "contentContainerStyle", "children", "testID", "color", "size", "edges", "numberOfLines", "maxFontSizeMultiplier"]);

// Every value handed to the platform, whatever the prop is called, except
// layout, callbacks and automation ids. For privacy checks: a leak through
// accessibilityValue.now, an aria-* prop or a new prop is found as well.
export function disclosed(renderer: Renderer): string {
  const out: string[] = [];
  const add = (value: unknown): void => {
    if (typeof value === "string" || typeof value === "number") out.push(String(value));
    else if (Array.isArray(value)) value.forEach(add);
    else if (value && typeof value === "object") Object.values(value).forEach(add);
  };

  for (const node of hosts(renderer)) {
    for (const [name, value] of Object.entries(node.props)) {
      if (!LAYOUT_PROPS.has(name)) add(value);
    }

    add(node.children.filter((child) => typeof child === "string"));
  }

  return out.join("\n");
}

// Painted progress fills: the only elements with a percentage width and full height.
export const fills = (renderer: Renderer): string[] =>
  hosts(renderer).flatMap((node) => {
    const style = Object.assign({}, ...[node.props.style].flat(9).filter(Boolean)) as { width?: unknown; height?: unknown };

    return style.height === "100%" && typeof style.width === "string" ? [style.width] : [];
  });

export const testIds = (renderer: Renderer): string[] => hosts(renderer).map((node) => node.props.testID as string | undefined).filter((id): id is string => Boolean(id));

export const allText = (renderer: Renderer): string => hosts(renderer, "rn-Text").map(textOf).join("\n");

// A disabled native control does not fire its handler; mirror that.
export async function press(node: Node): Promise<void> {
  await act(async () => {
    if (!node.props.disabled) {
      node.props.onPress?.({ stopPropagation() {} });
    }
  });
}

export async function type(node: Node, text: string): Promise<void> {
  await act(async () => {
    node.props.onChangeText(text);
  });
}

export const settle = (ms = 20): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
