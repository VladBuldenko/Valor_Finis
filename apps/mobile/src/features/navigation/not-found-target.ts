import type { RootRoute } from "../auth/recovery-state.ts";

// Where "Go to start" leads from the unknown-route screen (D-06). Always a route the
// current session state may open, so the button can never land on another unmatched or
// guarded path: signed-in users go to the app, signed-out users to sign-in, and a user in
// the middle of a password recovery stays inside the recovery step.
export type NotFoundTarget = "/" | "/sign-in" | "/reset-password";

export function notFoundTarget(route: RootRoute): NotFoundTarget {
  switch (route) {
    case "signed-out":
      return "/sign-in";
    case "recovery":
      return "/reset-password";
    case "app":
    case "loading":
      return "/";
    default: {
      const exhaustive: never = route;

      return String(exhaustive) as NotFoundTarget;
    }
  }
}
