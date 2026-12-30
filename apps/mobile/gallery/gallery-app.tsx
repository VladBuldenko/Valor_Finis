// The development-only component gallery. Section switching is plain state: no
// router, no account, no API client and no configuration of the product.
import { useEffect, useState, type ComponentType } from "react";
import { BackHandler, StyleSheet, useWindowDimensions, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AppText, Button, GraphiteProvider, IconButton, ScreenContainer } from "../src/ui/components/index.ts";
import { supportedLocales, type Locale } from "../src/ui/localization/locales.ts";
import { optionTestId, scopeTestId, uiIds, uiScopes } from "../src/ui/test-ids.ts";
import { sessionInstanceKeys } from "../src/ui/testing/session-instance-keys.ts";
import { spacing } from "../src/ui/tokens/spacing.ts";
import { GalleryContext, type RegionChoice } from "./context.ts";
import { createGalleryText, type GalleryKey } from "./i18n.ts";
import { Buttons, Cards } from "./sections/controls.tsx";
import { Dialogs, Sheets, States } from "./sections/feedback.tsx";
import { Accessibility, Localization, Privacy, Responsive } from "./sections/environment.tsx";
import { Colors, Icons, Overview, Typography } from "./sections/foundations.tsx";
import { AmountFields, SelectFields, TextFields } from "./sections/inputs.tsx";
import { GoalWidget, Progress, SpendingWidget } from "./sections/widgets.tsx";

const sections = [
  { id: "overview", title: "nav.overview", Content: Overview },
  { id: "typography", title: "nav.typography", Content: Typography },
  { id: "colors", title: "nav.colors", Content: Colors },
  { id: "icons", title: "nav.icons", Content: Icons },
  { id: "buttons", title: "nav.buttons", Content: Buttons },
  { id: "textFields", title: "nav.textFields", Content: TextFields },
  { id: "amountFields", title: "nav.amountFields", Content: AmountFields },
  { id: "selectFields", title: "nav.selectFields", Content: SelectFields },
  { id: "cards", title: "nav.cards", Content: Cards },
  { id: "goalWidget", title: "nav.goalWidget", Content: GoalWidget },
  { id: "spendingWidget", title: "nav.spendingWidget", Content: SpendingWidget },
  { id: "progress", title: "nav.progress", Content: Progress },
  { id: "states", title: "nav.states", Content: States },
  { id: "sheets", title: "nav.sheets", Content: Sheets },
  { id: "dialogs", title: "nav.dialogs", Content: Dialogs },
  { id: "localization", title: "nav.localization", Content: Localization },
  { id: "accessibility", title: "nav.accessibility", Content: Accessibility },
  { id: "privacy", title: "nav.privacy", Content: Privacy },
  { id: "responsive", title: "nav.responsive", Content: Responsive },
] as const satisfies readonly { id: string; title: GalleryKey; Content: ComponentType }[];

type SectionId = (typeof sections)[number]["id"];

const languageNames: Record<Locale, string> = { en: "EN", de: "DE", uk: "UK", ru: "RU" };
const EDGES = ["top", "left", "right", "bottom"] as const;

export function GalleryApp() {
  // Reset remounts the whole gallery, so every demo returns to its first state.
  const [epoch, setEpoch] = useState(0);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Gallery key={epoch} onReset={() => setEpoch((value) => value + 1)} />
    </SafeAreaProvider>
  );
}

function Gallery({ onReset }: { onReset: () => void }) {
  const [sectionId, setSectionId] = useState<SectionId | null>(null);
  const [language, setLanguage] = useState<Locale>("en");
  const [region, setRegion] = useState<RegionChoice>("auto");
  const [hideAmounts, setHideAmounts] = useState(false);
  const g = createGalleryText(language);
  // Beside two buttons a large title breaks inside words, so it gets its own row.
  const stacked = useWindowDimensions().fontScale > 1.3;
  const index = sections.findIndex((section) => section.id === sectionId);
  const section = index < 0 ? null : sections[index];
  const next = section ? sections[(index + 1) % sections.length] : null;

  useEffect(() => {
    if (sectionId === null) return undefined;

    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      setSectionId(null);

      return true;
    });

    return () => subscription.remove();
  }, [sectionId]);

  if (!__DEV__) {
    return <AppText>{g("app.devOnly")}</AppText>;
  }

  return (
    <GraphiteProvider hideAmounts={hideAmounts} language={language} region={region === "auto" ? undefined : region}>
      <GalleryContext.Provider value={{ g, language, region, setRegion }}>
        <ScreenContainer edges={EDGES} key={sectionId ?? "home"} testID={uiIds.gallery.screen}>
          <View style={stacked ? styles.toolbarStacked : styles.toolbar}>
            <View style={stacked ? null : styles.title}>
              <AppText variant="screenTitle">{section ? g(section.title) : g("app.title")}</AppText>
            </View>
            <View style={styles.actions}>
              <IconButton
                accessibilityLabel={g(hideAmounts ? "app.privacyOff" : "app.privacyOn")}
                icon={hideAmounts ? "visibilityOff" : "visibilityOn"}
                onPress={() => setHideAmounts((value) => !value)}
                testID={uiIds.gallery.privacy}
                variant="neutral"
              />
              <IconButton accessibilityLabel={g("app.reset")} icon="reset" onPress={onReset} testID={uiIds.gallery.reset} variant="neutral" />
            </View>
          </View>

          <View style={styles.languages}>
            {supportedLocales.map((locale) => (
              <Button
                accessibilityLabel={g("app.language", { name: languageNames[locale] })}
                compact
                key={locale}
                label={languageNames[locale]}
                onPress={() => setLanguage(locale)}
                testID={optionTestId(uiScopes.gallery.language, sessionInstanceKeys.keyFor("gallery_language", locale, uiScopes.gallery.language))}
                variant={locale === language ? "primary" : "secondary"}
              />
            ))}
          </View>

          {section ? (
            <>
              <Button
                label={g("app.back")}
                leftIcon="back"
                onPress={() => setSectionId(null)}
                testID={scopeTestId(uiScopes.gallery.nav, "close")}
                variant="tertiary"
              />
              <section.Content />
              {next ? (
                <Button
                  fullWidth
                  label={g("app.next", { name: g(next.title) })}
                  onPress={() => setSectionId(next.id)}
                  rightIcon="details"
                  testID={scopeTestId(uiScopes.gallery.nav, "action")}
                  variant="secondary"
                />
              ) : null}
            </>
          ) : (
            <>
              <AppText color="secondary">{g("app.subtitle")}</AppText>
              {sections.map((item) => (
                <Button
                  fullWidth
                  key={item.id}
                  label={g(item.title)}
                  onPress={() => setSectionId(item.id)}
                  rightIcon="details"
                  testID={optionTestId(uiScopes.gallery.nav, sessionInstanceKeys.keyFor("gallery_section", item.id, uiScopes.gallery.nav))}
                  variant="secondary"
                />
              ))}
            </>
          )}
        </ScreenContainer>
      </GalleryContext.Provider>
    </GraphiteProvider>
  );
}

const styles = StyleSheet.create({
  toolbar: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  toolbarStacked: { gap: spacing.xs },
  title: { flex: 1 },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.xs },
  languages: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
});
