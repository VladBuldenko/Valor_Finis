// The one instance-key source of the running app. Its salt is created when this
// module is first imported, so keys are stable for the whole JS runtime (one app
// launch) and are NOT rotated by sign-out. Screens import it instead of calling
// createInstanceKeys(), which would give a new salt and unstable keys.
import { createInstanceKeys, createSessionSalt } from "./instance-keys.ts";

export const sessionInstanceKeys = createInstanceKeys(createSessionSalt());
