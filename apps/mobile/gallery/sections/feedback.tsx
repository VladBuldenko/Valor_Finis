// Loading, empty, error and success, and the two overlays.
import { useRef, useState } from "react";

import {
  AppText, BottomSheet, Button, ConfirmDialog, EmptyState, ErrorState, LoadingState, SelectField, SuccessMessage, TextField, type ViewRef,
} from "../../src/ui/components/index.ts";
import { scopeTestId, uiIds, uiScopes } from "../../src/ui/test-ids.ts";
import type { IconName } from "../../src/ui/tokens/icons.ts";
import { useGallery } from "../context.ts";
import { Panel, usePretendWork } from "../parts.tsx";

const emptyKinds = ["expenses", "goals", "accounts", "budgets", "history"] as const;
const emptyIcons: Record<(typeof emptyKinds)[number], IconName> = { expenses: "expense", goals: "goal", accounts: "accounts", budgets: "budget", history: "activity" };

export function States() {
  const { g } = useGallery();
  const [kind, setKind] = useState<(typeof emptyKinds)[number]>("expenses");
  const [added, setAdded] = useState(false);
  const [failed, setFailed] = useState(true);
  const [help, setHelp] = useState(false);
  const [saved, setSaved] = useState(false);
  const retry = usePretendWork(() => setFailed(false));

  return (
    <>
      <Panel>
        <LoadingState />
        <AppText variant="caption">{g("states.loadingCompact")}</AppText>
        <LoadingState compact />
      </Panel>

      <SelectField
        label={g("states.kind")}
        onChange={(key) => {
          setKind(key as (typeof emptyKinds)[number]);
          setAdded(false);
        }}
        options={emptyKinds.map((key) => ({ key, label: g(`states.${key}`) }))}
        testIDScope={uiScopes.gallery.emptyKind}
        value={kind}
      />
      <Panel>
        <EmptyState
          action={{ label: g("states.add"), onPress: () => setAdded(true) }}
          description={g("states.emptyText")}
          icon={emptyIcons[kind]}
          secondaryAction={{ label: g("states.learn"), onPress: () => setAdded(true) }}
          testIDScope={uiScopes.gallery.empty}
          title={g("states.emptyTitle", { name: g(`states.${kind}`) })}
        />
        {added ? <AppText accessibilityLiveRegion="polite" align="center">{g("states.added")}</AppText> : null}
      </Panel>

      <Panel>
        {failed ? (
          <>
            <ErrorState
              action={{ label: g("states.support"), onPress: () => setHelp(true) }}
              message={g("states.errorText")}
              onRetry={retry.start}
              retrying={retry.busy}
              testIDScope={uiScopes.gallery.error}
            />
            {help ? <AppText accessibilityLiveRegion="polite" align="center" variant="helper">{g("states.supportText")}</AppText> : null}
          </>
        ) : (
          <>
            <AppText accessibilityLiveRegion="polite" align="center">{g("states.recovered")}</AppText>
            <Button fullWidth label={g("states.failAgain")} onPress={() => setFailed(true)} testID={scopeTestId(uiScopes.gallery.error, "secondary")} variant="secondary" />
          </>
        )}
      </Panel>

      <Button fullWidth label={g("states.success")} onPress={() => setSaved(true)} testID={uiIds.gallery.showSuccess} variant="secondary" />
      <SuccessMessage message={g("states.saved")} onDismiss={() => setSaved(false)} testID={uiIds.gallery.success} visible={saved} />
    </>
  );
}

export function Sheets() {
  const { g } = useGallery();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const opener = useRef<ViewRef>(null);

  return (
    <>
      <Button fullWidth label={g("overlay.openSheet")} onPress={() => setOpen(true)} ref={opener} testID={uiIds.gallery.openSheet} />
      <BottomSheet onClose={() => setOpen(false)} returnFocusRef={opener} testIDScope={uiScopes.gallery.sheet} title={g("overlay.sheetTitle")} visible={open}>
        <AppText>{g("overlay.sheetText")}</AppText>
        <TextField label={g("overlay.note")} onChangeText={setNote} testID={uiIds.gallery.sheetNote} value={note} />
        {Array.from({ length: 14 }, (_, index) => (
          <Panel key={index}>
            <AppText>{g("overlay.row", { number: index + 1 })}</AppText>
          </Panel>
        ))}
        <Button fullWidth label={g("overlay.done")} onPress={() => setOpen(false)} testID={uiIds.gallery.sheetAction} />
      </BottomSheet>
    </>
  );
}

export function Dialogs() {
  const { g } = useGallery();
  // The kind is kept while the dialog closes, so its words do not change on the way out.
  const [dialog, setDialog] = useState<{ kind: "save" | "delete"; visible: boolean }>({ kind: "save", visible: false });
  const [confirmed, setConfirmed] = useState(0);
  const close = () => setDialog((current) => ({ ...current, visible: false }));
  const finish = () => {
    setConfirmed((count) => count + 1);
    close();
  };
  // The two ways an owner can work: "save" reports `loading`, "delete" only
  // returns its promise. Each is its own operation.
  const saving = usePretendWork(finish);
  const deleting = usePretendWork(finish);
  const save = useRef<ViewRef>(null);
  const remove = useRef<ViewRef>(null);
  const destructive = dialog.kind === "delete";

  return (
    <>
      <AppText accessibilityLiveRegion="polite" variant="bodyMedium">{g("overlay.confirmed", { count: confirmed })}</AppText>
      <Button fullWidth label={g("overlay.openDialog")} onPress={() => setDialog({ kind: "save", visible: true })} ref={save} testID={uiIds.gallery.openDialog} />
      <Button fullWidth label={g("overlay.openDestructive")} onPress={() => setDialog({ kind: "delete", visible: true })} ref={remove} testID={uiIds.gallery.openDestructiveDialog} variant="secondary" />
      <ConfirmDialog
        confirmLabel={g(destructive ? "overlay.delete" : "overlay.confirm")}
        description={g(destructive ? "overlay.destructiveText" : "overlay.dialogText")}
        destructive={destructive}
        loading={saving.busy}
        onCancel={close}
        onConfirm={destructive ? deleting.run : saving.start}
        operationKey={dialog.kind}
        returnFocusRef={destructive ? remove : save}
        testIDScope={uiScopes.gallery.dialog}
        title={g(destructive ? "overlay.destructiveTitle" : "overlay.dialogTitle")}
        visible={dialog.visible}
      />
    </>
  );
}
