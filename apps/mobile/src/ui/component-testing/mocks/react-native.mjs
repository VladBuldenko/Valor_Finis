// Minimal stand-in for react-native: host elements are "rn-<Name>" so a test can
// read the exact props a component hands to the platform. Test controls live on
// globalThis.__rn.
import { createElement, useEffect, useRef } from "react";

const state = (globalThis.__rn ??= {
  reduceMotion: false,
  listeners: new Set(),
  announcements: [],
  focused: [],
  alerts: [],
  dismissals: [],
  window: { width: 390, height: 844, scale: 3, fontScale: 1 },
});

const host = (name) => {
  const Host = ({ children, ...props }) => createElement(`rn-${name}`, props, children);

  return Host;
};

export const View = host("View");
export const Text = host("Text");
export const TextInput = host("TextInput");
export const ActivityIndicator = host("ActivityIndicator");
export const RefreshControl = host("RefreshControl");
export const KeyboardAvoidingView = host("KeyboardAvoidingView");

export const ScrollView = ({ children, refreshControl, ...props }) => createElement("rn-ScrollView", props, refreshControl, children);

export const Pressable = ({ children, style, ...props }) =>
  createElement(
    "rn-Pressable",
    { ...props, style: typeof style === "function" ? style({ pressed: false }) : style, pressedStyle: typeof style === "function" ? style({ pressed: true }) : style },
    typeof children === "function" ? children({ pressed: false }) : children,
  );

// Closing takes time on iOS: `onDismiss` comes later, and only if the Modal is
// still mounted. A test plays that moment by running the queued __rn.dismissals.
export const Modal = ({ children, visible = true, onDismiss, ...props }) => {
  const latest = useRef(onDismiss);
  const was = useRef(visible);

  useEffect(() => {
    latest.current = onDismiss;
  });
  useEffect(() => {
    if (was.current && !visible) (state.dismissals ??= []).push(() => latest.current?.());
    was.current = visible;
  }, [visible]);
  useEffect(() => () => {
    latest.current = undefined;
  }, []);

  return visible ? createElement("rn-Modal", { ...props, visible }, children) : null;
};

export const StyleSheet = {
  create: (styles) => styles,
  flatten: (style) => (Array.isArray(style) ? Object.assign({}, ...style.map(StyleSheet.flatten)) : style || {}),
  absoluteFill: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  hairlineWidth: 1,
};

export const Platform = { OS: "ios", select: (options) => options.ios ?? options.default };
export const useWindowDimensions = () => state.window;
export const Keyboard = { dismiss() {} };
export const BackHandler = { addEventListener: () => ({ remove() {} }) };
export const Alert = { alert: (...args) => state.alerts.push(args) };

export const AccessibilityInfo = {
  isReduceMotionEnabled: async () => state.reduceMotion,
  addEventListener(name, listener) {
    const entry = { name, listener };

    state.listeners.add(entry);

    return { remove: () => state.listeners.delete(entry) };
  },
  announceForAccessibility: (message) => state.announcements.push(message),
  sendAccessibilityEvent: (handle, type) => state.focused.push({ handle, type }),
};

class Value {
  constructor(value) {
    this.value = value;
  }

  setValue(value) {
    this.value = value;
  }
}

export const Animated = {
  Value,
  View: host("AnimatedView"),
  timing: (value, config) => ({
    start(done) {
      value.value = config.toValue;
      state.lastAnimation = { toValue: config.toValue, duration: config.duration };
      done?.({ finished: true });
    },
    stop() {},
  }),
};
