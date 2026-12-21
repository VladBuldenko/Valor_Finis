import { useRouter } from "expo-router";

import { useRootRoute } from "../auth/auth-context";
import { AuthButton, AuthScreen } from "../auth/auth-screen";
import { notFoundTarget } from "./not-found-target";

// The screen for a link or route that matches nothing (D-06). It uses the same frame and
// controls as the other plain screens, in English like the rest of the app, and it never
// shows or logs the unmatched path: a malformed link can carry a credential. Navigation
// goes through a fixed target chosen from the session state, never from the bad URL.
export function NotFoundScreen() {
  const router = useRouter();
  const { route } = useRootRoute();

  return (
    <AuthScreen title="Page not found" subtitle="This link does not lead to a page in the app.">
      <AuthButton label="Go to start" onPress={() => router.replace(notFoundTarget(route))} />
    </AuthScreen>
  );
}
