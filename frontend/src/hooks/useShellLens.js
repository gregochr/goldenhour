import { useRef, useState } from 'react';
import useStuckSentinel from './useStuckSentinel.js';

/**
 * The lens's early half (`shell-app-split-plan.md` W6): the sentinel that says whether the bar has left its resting
 * place, the This week section's node, and the shell root the lens's measurements are written on (F7). Called at the slot where the two sat in `WindowFirstShell`, before any
 * layout effect the shell owns, so the observer effect inside `useStuckSentinel` keeps its place in the order. The
 * late half (the conflict, the past-week state and the reserve) is `useShellLensPlan`, called far below.
 *
 * <p>Whether the lens bar has left its resting place, and the sentinel that answers it.
 *
 * <p>The bar is the pane's only sticky element, so it needs a treatment that says which of its two
 * states it is in — without it, a bar overlapping content it is scrolling over reads as part of
 * that content. The design's own answer is a shadow and a raised bottom border, and its own
 * mechanism is a 1px sentinel above the bar.
 *
 * <p>⚠️ <b>No offset, and that is a measured value rather than a default.</b> The sentinel's
 * {@code rootMargin} insets by the line the bar rests at, which M3 made the masthead's measured
 * height because the bar was believed to stick below a pinned masthead. It never was pinned
 * (`index.css`'s `.wf-mast`), and since the anchoring fix the bar rests at the viewport's own top
 * edge, so the line is zero. A phase that pins the masthead for real has to hand the height back
 * in here, or the shadow arrives a masthead's worth of scroll late.
 *
 * <p>The This week section, watched by `useLensPastWeek` (screen-spec.md D6) to know the lens has been scrolled past: the
 * lens belongs to This week and is not drawn below it.
 *
 * <p>⚠️ The watched element is the SECTION, not a 1px sentinel at its end, and that is deliberate. An IntersectionObserver
 * reports only a change of "intersecting", so a 1px marker that starts below the viewport is missed whenever the page jumps
 * over it in one frame (a fast fling, the Further ahead jump, scroll restoration): below and above are both "not
 * intersecting". The section is taller than the viewport and intersects at the top of the page, so every jump from the top
 * to past its end flips the state and is reported. The line it is measured against is the lens's own bottom edge (plus a
 * little), not the viewport top: the Further ahead jump parks the next heading just under the lens, which is the case the
 * viewport-top line missed. A state, not a ref: the observer is built when the node arrives.
 *
 * @returns {{lensSentinelRef: Function, lensStuck: boolean, weekNode: ?Element, setWeekNode: Function,
 *   shellRef: {current: ?Element}}} the sentinel's callback ref and whether it has passed, the This week section's node
 *   with the callback ref that sets it, and the shell root's ref
 */
export default function useShellLens() {
  const [lensSentinelRef, lensStuck] = useStuckSentinel();
  const [weekNode, setWeekNode] = useState(null);
  /**
   * The arm's root, and the element that hosts `--wf-lens-reserve` and `--wf-lens-h`. Ask, Find, the dock and the
   * area sheet read this ref too.
   *
   * <p>Both are written imperatively by {@code useLensReserve} rather than rendered in a `style` on the root
   * (`WindowFirstShell.jsx`, `ref={shellRef}`). A `style` added there would not wipe them: React updates a style
   * object key by key and never rewrites `cssText`, so a custom property it does not know about survives every
   * re-render. The alternative — measuring into state and rendering it — puts a `setState` inside a
   * `ResizeObserver` callback for properties that affect no layout of their own.
   */
  const shellRef = useRef(null);
  return {
    lensSentinelRef, lensStuck, weekNode, setWeekNode, shellRef,
  };
}
