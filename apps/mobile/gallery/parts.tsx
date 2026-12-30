// Small layout helpers of the gallery itself; not part of the library.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { AppText, Card } from "../src/ui/components/index.ts";
import { spacing } from "../src/ui/tokens/spacing.ts";

export function Block({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={styles.block}>
      {title ? <AppText variant="cardTitle">{title}</AppText> : null}
      {children}
    </View>
  );
}

export function Panel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Card>
      {title ? <AppText variant="cardTitle">{title}</AppText> : null}
      {children}
    </Card>
  );
}

export const Row = ({ children }: { children: ReactNode }) => <View style={styles.row}>{children}</View>;

// A pretend operation: busy for a moment, then `done`. No network is involved.
// A second start while it runs is ignored; unmounting cancels it. `run` also
// returns the end of the work, or false if it did not start, for ConfirmDialog.
export function usePretendWork(done: () => void, milliseconds = 1200) {
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const run = (): false | Promise<void> => {
    if (timer.current) return false;

    setBusy(true);

    return new Promise((resolve) => {
      timer.current = setTimeout(() => {
        timer.current = null;
        setBusy(false);
        done();
        resolve();
      }, milliseconds);
    });
  };

  return { busy, run, start: () => void run() };
}

const styles = StyleSheet.create({
  block: { gap: spacing.xs },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.xs },
});
