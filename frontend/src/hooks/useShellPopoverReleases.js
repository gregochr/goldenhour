/** Releases a popover whose button has gone, during render. */
export default function useShellPopoverReleases(input) {
  const { data, p, layers, isMobile, lensPlan } = input;
  const { awayLight, origin } = data;
  const { light } = p;
  const { lightPopOpen, setLightPopOpen, lensPopover, setLensPopover } = layers;
  const { lensPast } = lensPlan;
  // The popover belongs to a phone light that exists: it never reopens unasked when the light goes away (an origin
  // move to a place with no light) or the window grows past the phone width.
  const lightShown = Boolean(origin ? awayLight : light);
  if (lightPopOpen && (!isMobile || !lightShown)) setLightPopOpen(false);
  // The lens popovers belong to a phone lens that is drawn: never reopened unasked by a resize or by scrolling back.
  if (lensPopover && (!isMobile || lensPast.hidden)) setLensPopover(null);
  return { lightShown };
}
