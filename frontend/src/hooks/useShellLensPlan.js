import { useCallback, useMemo } from 'react';
import { buildPlanConflict } from '../utils/planConflicts.js';
import { FURTHER_AHEAD_HEADING_ID } from '../utils/screenSections.js';
import useLensPastWeek from './useLensPastWeek.js';
import useLensReserve from './useLensReserve.js';

/** The lens's height before it is measured: a phone's one 44px button, and the single row from 640px. */
const LENS_GUESS_PHONE = 49;
const LENS_GUESS_WIDE = 54;

/**
 * The lens's late half (`shell-app-split-plan.md` W6): the plan's conflict and the action that answers it, the
 * past-week state and the reserve. It is called at the slot these sat at in `WindowFirstShell`, after `useDockEdge`
 * and every other shell layout effect above it, because `useLensPastWeek` carries two layout effects and
 * `useLensReserve` an effect whose order against them must not change. The early half is `useShellLens`.
 *
 * @param {object} inputs what the lens reads
 * @param {Array} inputs.windowCards the window cards the plan is built from
 * @param {?object} inputs.origin the reader's origin
 * @param {?object} inputs.reachLens the page-wide reach lens
 * @param {?object} inputs.ratingLens the page-wide rating lens
 * @param {boolean} inputs.reachMeasured whether any drive time is measured
 * @param {?Element} inputs.weekNode the This week section's node
 * @param {boolean} inputs.isMobile whether the phone arm is drawn
 * @param {{current: ?Element}} inputs.shellRef the shell's root, which hosts the reserve's custom properties
 * @param {boolean} inputs.lensSheetOpen the phone's filter sheet is up, which holds the lens drawn
 * @returns {{conflict: ?object, applyConflictAction: Function, lensPast: object}} the plan's conflict, the
 *   re-created-every-render action handler and the past-week state
 */
export default function useShellLensPlan({
  windowCards, origin, reachLens, ratingLens, reachMeasured, weekNode, isMobile, shellRef, lensSheetOpen,
}) {
  /**
   * The plan's way out of a lens that has shut it — the bar's controls, reached from the message.
   *
   * <p>The action is a descriptor {@code planConflicts.js} builds and this renders, rather than a
   * pair of callbacks per axis, so a third axis would not widen anything here. It moves the
   * <b>page-wide</b> lens, which is exactly what the reader asked for.
   *
   * <p>Nothing here is gated. A reach action only exists when a wider tier would put something on
   * screen, and a LITE reader is pinned to "Any" — so {@code buildPlanConflict} never offers them
   * one, with no role anywhere in the path.
   *
   * <p><b>A focus move, because the pressed button unmounts.</b> The verdict's button sits in the
   * line it is replacing, so a keyboard reader would be dropped at {@code <body>} having just asked
   * to be shown something. Focus goes to the first card of the sunrise row, which is what the
   * reader has just been shown (matrix-axis plan D20 — the row-major DOM the rails restructure
   * introduced means the first {@code [data-testid="wf-heat-card-button"]} in document order is the
   * first day's sunrise card rather than the first day's own first window, but it is still the
   * visually top-left card). When the next state is still empty (a rating fix that reveals a reach
   * verdict) there is no card, so focus falls back to the new verdict's button, then the readout.
   */
  const applyConflictAction = (action) => {
    if (action?.kind === 'reach') reachLens?.selectTier(action.id);
    else if (action?.kind === 'rating') ratingLens?.selectFloor(action.id);
    else return;
    // ⚠️ The card's inner BUTTON (`wf-heat-card-button`), not the card: a control card is a `<div>` now
    // (a11y-heat-card-plan.md), so the card itself takes no focus. An AWAY window keeps its matrix cell
    // as a `<div>` with no button inside (plan §3 rule 14 — a control with no visible effect is
    // banned), and `querySelector` returns DOM order — so on a plan whose first rendered day is a
    // travel day, focusing the card selector would be a no-op and the reader dropped at `<body>`: the
    // exact defect this move exists to prevent. Deferred a frame because the matrix is re-rendering on this very commit, and
    // optional-CALLED because jsdom implements no layout.
    requestAnimationFrame(() => {
      const target = document.querySelector('[data-testid="wf-heat-card-button"]')
        ?? document.querySelector('[data-testid="window-first-lens-verdict-act"]')
        ?? document.querySelector('[data-testid="window-first-lens-readout"]');
      target?.focus?.();
    });
  };

  /**
   * The one message the whole plan may carry, and null when it carries none.
   *
   * <p>The lens bar's verdict line, because it is about the plan rather than one window (plan-matrix §6 M2.6;
   * lens-verdict-line-plan.md moved it off a card above the matrix).
   * Its per-window counterpart is the deleted window popup's quiet sentence, and the two land together: neither
   * alone covers what the deleted per-card ladder covered.
   */
  const conflict = useMemo(() => buildPlanConflict({
    cards: windowCards,
    origin: origin ?? null,
    tierId: reachLens?.tierId,
    limitMinutes: reachLens?.tier?.limitMinutes ?? null,
    floorId: ratingLens?.floorId,
    minRating: ratingLens?.minRating ?? null,
    reachMeasured,
  }), [windowCards, origin, reachLens?.tierId, reachLens?.tier,
    ratingLens?.floorId, ratingLens?.minRating, reachMeasured]);

  /**
   * The lens belongs to This week (screen-spec.md D6; lens-this-week-only-plan.md): past This week it is not drawn, at every
   * width. The state is lifted here, out of the bar, because `useLensReserve` needs it too and cannot see inside the bar.
   * Never while the plan-conflict verdict shows (`enabled`): a warning with an action is not to be hidden.
   *
   * <p>The first-paint guess is the lens's height at the width: a phone's one button (49px), a
   * desktop's single row (53.5px); the measurement replaces it as soon as the bar mounts.
   */
  const lensVerdictShown = Boolean(conflict?.line);
  const getLensFocusTarget = useCallback(() => document.getElementById(FURTHER_AHEAD_HEADING_ID), []);
  const lensPast = useLensPastWeek({
    enabled: !lensVerdictShown,
    weekNode,
    guessHeight: isMobile ? LENS_GUESS_PHONE : LENS_GUESS_WIDE,
    getFocusTarget: getLensFocusTarget,
    held: lensSheetOpen,
  });
  // `hidden` here is "Further ahead's top assumes the lens is gone": true unless the verdict holds the lens drawn. It is
  // NOT `lensPast.hidden`: the Further ahead jump scrolls with margins read BEFORE the lens flips, so they must already
  // exclude it, or the jump leaves a lens-sized gap above the heading.
  useLensReserve(shellRef, { hidden: !lensVerdictShown });

  return { conflict, applyConflictAction, lensPast };
}
