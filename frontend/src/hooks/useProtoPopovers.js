export default function useShellPopoverReleases({ brief, light, layers, isMobile, lensPast }) {
  const lightShown = Boolean(brief.origin ? brief.awayLight : light);
  if (layers.lightPopOpen && (!isMobile || !lightShown)) layers.setLightPopOpen(false);
  if (layers.lensPopover && (!isMobile || lensPast.hidden)) layers.setLensPopover(null);
  return lightShown;
}
