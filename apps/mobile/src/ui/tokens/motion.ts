// Motion tokens. Durations are milliseconds. When the user prefers reduced
// motion every duration collapses to 0 and transforms are dropped; state must
// then still be understandable from text, icon and colour (see motionDuration).
import { opacity } from "./opacity.ts";

const duration = { short: 120, standard: 200, extended: 320 } as const;

export const motion = {
  duration,
  // cubic-bezier control points [x1, y1, x2, y2] (Material 3 standard curves).
  easing: {
    standard: [0.2, 0, 0, 1],
    decelerate: [0, 0, 0, 1],
    accelerate: [0.3, 0, 1, 1],
  },
  // Composed from the tokens: the pressed opacity is defined once, in opacity.ts.
  pressFeedback: { duration: duration.short, pressedOpacity: opacity.pressed },
  overlayTransition: { duration: duration.standard },
  // Navigation transitions use the platform defaults of the native stack; do not
  // override them per screen.
  navigationTransition: "platform-default",
} as const;

export type MotionDuration = keyof typeof motion.duration;

// Pure helper so the reduced-motion rule has one implementation and one test.
export function motionDuration(token: MotionDuration, reduceMotion: boolean): number {
  return reduceMotion ? 0 : motion.duration[token];
}
