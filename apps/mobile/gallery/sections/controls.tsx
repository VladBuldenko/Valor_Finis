// Buttons, icon buttons and cards. Every press gives visible feedback.
import { useState } from "react";

import { AppText, Button, Card, Divider, IconButton, SectionHeader } from "../../src/ui/components/index.ts";
import { uiIds } from "../../src/ui/test-ids.ts";
import { useGallery } from "../context.ts";
import { Panel, Row, usePretendWork } from "../parts.tsx";

export function Buttons() {
  const { g } = useGallery();
  const [presses, setPresses] = useState(0);
  const [unread, setUnread] = useState(3);
  const press = () => setPresses((count) => count + 1);
  const loading = usePretendWork(press);

  return (
    <>
      <AppText accessibilityLiveRegion="polite" variant="bodyMedium">{g("app.pressed", { count: presses })}</AppText>
      <Panel>
        <Button fullWidth label={g("buttons.primary")} onPress={press} testID={uiIds.gallery.buttonPrimary} />
        <Button fullWidth label={g("buttons.secondary")} onPress={press} testID={uiIds.gallery.buttonSecondary} variant="secondary" />
        <Button fullWidth label={g("buttons.ghost")} onPress={press} testID={uiIds.gallery.buttonGhost} variant="tertiary" />
        <Button fullWidth label={g("buttons.destructive")} leftIcon="delete" onPress={press} testID={uiIds.gallery.buttonDestructive} variant="destructive" />
        <Button disabled fullWidth label={g("buttons.disabled")} onPress={press} testID={uiIds.gallery.buttonDisabled} />
        <Button fullWidth label={g("buttons.loading")} loading={loading.busy} onPress={loading.start} testID={uiIds.gallery.buttonLoading} />
        <Button compact label={g("buttons.compact")} onPress={press} testID={uiIds.gallery.buttonCompact} variant="secondary" />
        <Button fullWidth label={g("buttons.long")} leftIcon="goal" onPress={press} rightIcon="details" testID={uiIds.gallery.buttonLong} variant="secondary" />
      </Panel>
      <Panel title={g("buttons.iconHeading")}>
        <Row>
          <IconButton accessibilityLabel={g("buttons.chat")} icon="assistant" onPress={press} testID={uiIds.gallery.iconPrimary} variant="primary" />
          <IconButton accessibilityLabel={g("buttons.profile")} icon="profile" onPress={press} testID={uiIds.gallery.iconNeutral} variant="neutral" />
          <IconButton accessibilityLabel={g("buttons.menu")} icon="menu" onPress={press} testID={uiIds.gallery.iconSubtle} />
          <IconButton
            accessibilityLabel={g("buttons.notifications")}
            icon="notifications"
            onPress={() => {
              setUnread((count) => (count === 0 ? 3 : 0));
              press();
            }}
            testID={uiIds.gallery.iconBadge}
            unreadCount={unread}
          />
          <IconButton accessibilityLabel={g("buttons.delete")} icon="delete" onPress={press} testID={uiIds.gallery.iconDestructive} variant="destructive" />
          <IconButton accessibilityLabel={g("buttons.more")} disabled icon="more" onPress={press} testID={uiIds.gallery.iconDisabled} variant="neutral" />
        </Row>
      </Panel>
    </>
  );
}

export function Cards() {
  const { g } = useGallery();
  const [presses, setPresses] = useState(0);
  const press = () => setPresses((count) => count + 1);

  return (
    <>
      <SectionHeader
        action={<Button compact label={g("cards.sectionAction")} onPress={press} testID={uiIds.gallery.sectionAction} variant="tertiary" />}
        description={g("cards.sectionHint")}
        icon="goal"
        title={g("cards.section")}
      />
      <Card>
        <AppText variant="cardTitle">{g("cards.elevated")}</AppText>
        <Divider />
        <AppText color="secondary">{g("overview.intro")}</AppText>
      </Card>
      <Card variant="outlined">
        <AppText variant="cardTitle">{g("cards.outlined")}</AppText>
      </Card>
      <Card variant="flat">
        <AppText variant="cardTitle">{g("cards.flat")}</AppText>
      </Card>
      <Card accessibilityLabel={g("cards.pressable")} onPress={press} testID={uiIds.gallery.card}>
        <AppText variant="cardTitle">{g("cards.pressable")}</AppText>
      </Card>
      <AppText accessibilityLiveRegion="polite" variant="bodyMedium">{g("app.pressed", { count: presses })}</AppText>
    </>
  );
}
