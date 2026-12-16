import { useEffect, useState } from 'react';

/** Sub-pixel slack: a scroller "at the end" can sit a fraction short of it, and fractional widths round. */
const SLACK_PX = 2;

/**
 * Whether a horizontal scroller still has more to show to its right (Fell F5d, Your places on a phone): it overflows
 * AND is not scrolled to the end. The caller marks the scroller with it, and a CSS mask draws the fade; nothing about
 * the scroller's content or its accessibility tree changes.
 *
 * <p>Measured, never assumed: on the scroll event, on a resize of the scroller, and whenever {@code deps} change (the
 * chips changed). Inert while {@code enabled} is false, so a desktop never measures and never marks anything.
 *
 * @param {{current: ?HTMLElement}} ref the scroller
 * @param {boolean} enabled whether the fade can show at all (phone only)
 * @param {string} contentKey changes when the scroller's content does
 * @returns {boolean} true while the right edge should fade
 */
export default function useScrollEndFade(ref, enabled, contentKey) {
  const [fade, setFade] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) {
      setFade(false);
      return undefined;
    }
    const measure = () => {
      const more = el.scrollWidth > el.clientWidth + SLACK_PX
        && el.scrollLeft + el.clientWidth < el.scrollWidth - SLACK_PX;
      setFade(more);
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => {
      el.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, [ref, enabled, contentKey]);
  return fade;
}
