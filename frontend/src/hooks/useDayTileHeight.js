import { useEffect, useState } from 'react';

/**
 * `.wf-dhrow`'s own rendered height, published as `--wf-dh-h` for the two rails' sticky `top`
 * calc (matrix-axis plan D11(b)) — the day-tile row sits ABOVE both rails, so each rail has to
 * know how tall it is to pin directly beneath it.
 *
 * <p>A STATE-carrying callback ref, not a plain {@code useRef}: the node exists only in the
 * desktop branch and arrives and leaves on every viewport flip, and a plain ref plus an effect
 * with an empty dependency array would run once against whatever was mounted at that moment and
 * never again — the exact defect `plan-matrix-plan.md`'s M3 already recorded against a
 * conditionally-mounted sentinel. Depending on the NODE itself is what makes the effect re-run on
 * arrival and on departure.
 */
export function useDayTileHeight() {
  const [dhrowNode, setDhrowNode] = useState(null);

  useEffect(() => {
    if (!dhrowNode || typeof ResizeObserver === 'undefined') return undefined;
    // The property lands on the SECTION, the common ancestor of the tile row and both rails' sticky
    // `top` calcs — the same reasoning `useLensReserve` already applies to `--wf-lens-h`.
    const section = dhrowNode.closest('.wf-hstrip-block');
    if (!section) return undefined;
    // Synchronous measure on attach (the `useLensReserve` shape) — the observer covers everything
    // after. A resize/RO write while the pane is `hidden` (a background tab) is inert and simply
    // self-corrects on return; that is not the forbidden zero FALLBACK, which is a literal baked
    // into the stylesheet rather than a real, if stale, measurement.
    const write = () => {
      section.style.setProperty('--wf-dh-h', `${Math.round(dhrowNode.getBoundingClientRect().height)}px`);
    };
    write();
    const observer = new ResizeObserver(write);
    observer.observe(dhrowNode);
    return () => {
      observer.disconnect();
      section.style.removeProperty('--wf-dh-h');
    };
  }, [dhrowNode]);

  return setDhrowNode;
}
