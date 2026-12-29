// Opacity and layering tokens. Numbers only; semantic use is in theme/.
export const opacity = {
  pressed: 0.72,
  // There is deliberately no "disabled" opacity: a disabled control uses the
  // action.disabled COLOURS (theme). Adding opacity on top would stack the two and
  // destroy legibility.
  backdrop: 0.48,
  skeleton: 0.6,
} as const;

// Stacking order for overlapping surfaces. Keep gaps so a layer can be inserted.
export const zIndex = {
  base: 0,
  raised: 10,
  floatingNav: 100,
  sheet: 200,
  overlay: 300,
  toast: 400,
} as const;
