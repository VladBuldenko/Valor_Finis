// Instance types of the host components a caller may hold a ref to.
import type { ComponentRef } from "react";
import type { Text, TextInput, View } from "react-native";

export type ViewRef = ComponentRef<typeof View>;
export type TextRef = ComponentRef<typeof Text>;
export type TextInputRef = ComponentRef<typeof TextInput>;
