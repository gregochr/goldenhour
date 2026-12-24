/**
 * Releases `WindowFirstShell`'s two phone popovers during render once their button is not drawn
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
 * @param {?string} input.lensPopover
 * @param {function} input.setLensPopover
 * @param {{hidden: boolean}} input.lensPast
 * @returns {boolean} whether a light is shown
 */
export default function useShellPopoverReleases({
  origin, awayLight, light, isMobile, lightPopOpen, setLightPopOpen, lensPopover, setLensPopover, lensPast,
}) {
  // The popover belongs to a phone light that exists: it never reopens unasked when the light goes away (an origin
  // move to a place with no light) or the window grows past the phone width.
  const lightShown = Boolean(origin ? awayLight : light);
  if (lightPopOpen && (!isMobile || !lightShown)) setLightPopOpen(false);
  // The lens popovers belong to a phone lens that is drawn: never reopened unasked by a resize or by scrolling back.
  if (lensPopover && (!isMobile || lensPast.hidden)) setLensPopover(null);
  return lightShown;
}
