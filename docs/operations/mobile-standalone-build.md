# Standalone mobile build (EAS)

Task VF-MVP-MOBILE-FINAL-003. This describes how to produce an installable build of Valor Finis that runs **without Metro
and without Expo Go**. Configuration is committed; **no build has been made yet**. See "Status".

## Status

| Item | State |
|---|---|
| `app.json` identity, `eas.json` profiles, `expo-dev-client` | DONE, checked locally (tests, exported iOS and Android bundles) |
| EAS project, EAS environment variables | **NOT DONE**: needs the owner's confirmation (section 2) |
| iOS device build (`preview`) | **BLOCKED**: needs a paid Apple Developer account, a registered iPhone and the steps in section 2 |
| Install and run on a physical iPhone | **NOT CONFIRMED**: nothing has been installed. Only the owner can confirm it |
| Android build | configured, **not built** |
| Store release | out of scope |

## 1. What is configured

| Setting | Value |
|---|---|
| Display name | Valor Finis |
| iOS `bundleIdentifier` and Android `package` | `com.vladbuldenko.valorfinis` (proposed; permanent once registered with Apple or Google) |
| URL scheme | `valorfinis` (unchanged). Auth emails return to `valorfinis://auth/callback` |
| Version | `1.0.0`; build numbers start at `1` and are incremented by EAS (`appVersionSource: remote`) |
| Permissions | camera and photos (unchanged), no microphone |
| Minimum OS (Expo SDK 58) | iOS 16.4, Android 7 (API 24) |

Profiles in `apps/mobile/eas.json`:

| Profile | Use |
|---|---|
| `development` | development client for the iOS Simulator and an Android APK; needs Metro |
| `preview` | **self-contained internal build**: iOS ad hoc build for registered iPhones, Android APK; no Metro, no Expo Go |
| `preview-simulator` | same app for the iOS Simulator; **needs no Apple account**, so it is the cheapest proof that the standalone app starts |
| `production` | store distribution, for a later release |

The app needs three public settings at build time. `EXPO_PUBLIC_*` values are written into the JavaScript bundle by the
build; without them the app throws at start (`src/config/env.ts`). They are public by design and **must never be a server
secret** (no `service_role` key, database URL or password). A test checks that the app reads only these three names.

## 2. Owner steps (one time)

Each step uses an account or a paid service, so it is the owner's decision.

1. **Confirm the identifier** `com.vladbuldenko.valorfinis` (or give another). Apple registers it on the first signed build.
2. **Create the EAS project**, choosing the personal account or the team: `cd apps/mobile && npx eas-cli@latest init`.
   It writes `extra.eas.projectId` into `app.json`; commit that change.
3. **Set the three public settings** for the `preview` environment (and later `production`), as plain text, using the
   same values as the current local `.env.local`:
   ```bash
   npx eas-cli@latest env:set --name EXPO_PUBLIC_API_URL --value "<production API URL>" --environment preview --visibility plaintext
   npx eas-cli@latest env:set --name EXPO_PUBLIC_SUPABASE_URL --value "<Supabase project URL>" --environment preview --visibility plaintext
   npx eas-cli@latest env:set --name EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY --value "<publishable key>" --environment preview --visibility plaintext
   ```
   Do not use the `secret` visibility: EAS requires client-side variables to be plain text or sensitive, and a value inside
   the app is public in any case.
4. **Apple Developer Program** (paid membership) is required for a build that installs on a physical iPhone, limited to
   100 devices a year.
5. **Register the iPhone**: `npx eas-cli@latest device:create`, open the link it prints on the iPhone and install the
   profile. A newly registered device can take up to 72 hours to be accepted by Apple; the first build may fail until then.
6. **Developer Mode** on the iPhone: Settings, Privacy & Security, Developer Mode, on, restart.
7. In the Supabase dashboard confirm that `valorfinis://auth/callback` is in the redirect allowlist (roadmap item 4). This
   repository does not change it.

## 3. Build and install

```bash
cd apps/mobile
npm ci
npx eas-cli@latest build --platform ios --profile preview
```

EAS asks for the Apple sign-in (with two-factor) on the first build and creates the certificate and the ad hoc
provisioning profile. When the build finishes, open the install link or scan the QR code **on the iPhone**. Anyone who has
the link can try to install, but only registered devices can run it; do not post the link publicly.

Without Apple: `npx eas-cli@latest build --platform ios --profile preview-simulator` builds for the Simulator; download the
`.tar.gz` from the build page, unpack it and drag the `.app` onto the Simulator.

Android (not run): `npx eas-cli@latest build --platform android --profile preview` produces an APK.

Builds run in Expo's cloud with a supported Xcode. The local Xcode (26.3) is below the Expo SDK 58 minimum (26.4), so do
not build iOS locally.

## 4. Short check on the installed app

Run only on the installed `preview` build, and record the result in a QA evidence file. Nothing here is passed until the
owner confirms it.

1. The app starts from its icon with Metro stopped and Expo Go closed; sign in; data is shown.
2. D-01: with the keyboard open on a form, one tap on Save or Send submits once.
3. PR #143 visuals: budget amount messages, proposal expiry wording, "More reserved than available" heading, the reset
   password resend state, and an unknown link shows the "Page not found" screen.
4. A sign-up or reset email opens the app through `valorfinis://auth/callback`.
