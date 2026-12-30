// Call once, BEFORE dynamically importing any component. `aliases` maps an exact
// import specifier to a mock file next to the calling test.
import { register } from "node:module";

export function registerComponentLoader(aliases: Record<string, string> = {}): void {
  const mock = (name: string) => new URL(`./mocks/${name}`, import.meta.url).href;

  register("./loader.mjs", import.meta.url, {
    data: {
      aliases: {
        "react-native": mock("react-native.mjs"),
        "react-native-safe-area-context": mock("safe-area-context.mjs"),
        "@expo/vector-icons/Ionicons": mock("ionicons.mjs"),
        ...aliases,
      },
    },
  });
}
