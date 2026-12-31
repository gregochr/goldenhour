/**
 * Releases `WindowFirstShell`'s phone light popover and lens filter sheet during render once their button is not drawn
 * (`shell-app-split-plan.md` F6). A hook, though it calls none: it sets state during render, which React allows only
 * from a component or a hook.
 *
 * @param {object} input
 * @param {?object} input.origin the away origin, or null at home
 * @param {?object} input.awayLight today's light at the origin
 * @param {?object} input.light today's light at home
 * @param {boolean} input.isMobile
 * @param {boolean} input.lightPopOpen
 * @param {function} input.setLightPopOpen
 * @param {boolean} input.lensSheetOpen
 * @param {function} input.setLensSheetOpen
 * @returns {boolean} whether a light is shown
 */
export default function useShellPopoverReleases({
  origin, awayLight, light, isMobile, lightPopOpen, setLightPopOpen, lensSheetOpen, setLensSheetOpen,
}) {
  // The popover belongs to a phone light that exists: it never reopens unasked when the light goes away (an origin
  // move to a place with no light) or the window grows past the phone width.
  const lightShown = Boolean(origin ? awayLight : light);
  if (lightPopOpen && (!isMobile || !lightShown)) setLightPopOpen(false);
  // The filter sheet belongs to the phone layout: never reopened unasked by a resize. (The lens is held drawn while
  // the sheet is up, `useLensPastWeek`, so it cannot be hidden under it.)
  if (lensSheetOpen && !isMobile) setLensSheetOpen(false);
  return lightShown;
}
