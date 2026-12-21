import React from 'react';
import PropTypes from 'prop-types';
import WindowFirstLensBar from '../WindowFirstLensBar.jsx';

/**
 * The lens bar and the 1px sentinel above it (`shell-app-split-plan.md` W6), mounted together or not at all. It renders
 * its two siblings directly, with no wrapper element, so the sentinel still scrolls away where the sticky bar below it
 * does not.
 *
 * <p>Plan only, and that is the design's own heading for it ("Lens bar (Plan only)"). The bar
 * filters SPOTS; the almanac feed has none, so on Coming up it would gate nothing — §6's
 * "no control gates on data that does not exist", and its own footer would read "0 spots
 * across 5 windows" over a pane containing neither. It is unmounted rather than hidden so
 * the sticky bar cannot take a scroll position with it.
 *
 * @param {object} props
 * @param {boolean} props.operationsShown whether Operations covers the screen (neither piece is drawn then)
 * @param {?object} props.reachLens the page-wide reach lens (nothing is drawn without it)
 * @param {?object} props.ratingLens the page-wide rating lens (nothing is drawn without it)
 * @param {Function} props.sentinelRef the callback ref `useStuckSentinel` hands out for the sentinel
 * @param {boolean} props.stuck whether the bar has left its resting place
 * @param {{hidden: boolean, attachLens: Function, focusProps: object}} props.past `useLensPastWeek`'s result
 * @param {?object} props.origin the reader's origin, whose base name the bar shows
 * @param {?object} props.conflict the plan's conflict, whose line is the readout's verdict
 * @param {Function} props.onVerdictAction the verdict button's handler
 * @param {?string} props.popover the phone lens's open popover: `'drive'`, `'rating'` or null
 * @param {Function} props.onPopoverChange sets the open popover
 */
export default function ShellLensBar({
  operationsShown, reachLens, ratingLens, sentinelRef, stuck, past, origin, conflict, onVerdictAction,
  popover, onPopoverChange,
}) {
  if (operationsShown || !reachLens || !ratingLens) return null;
  return (
    <>
      <div
        ref={sentinelRef}
        data-testid="window-first-lens-sentinel"
        aria-hidden="true"
        // 1px and empty. It exists to scroll away where the bar above it does not — see
        // `useStuckSentinel`. Rendered inside the same conditional as the bar so the observer's
        // target and its subject come and go together; a sentinel that outlived the bar would
        // report a stick for an element that is not on the page.
        className="wf-lens-sentinel"
      />
      <WindowFirstLensBar
        stuck={stuck}
        hidden={past.hidden}
        attachLens={past.attachLens}
        focusProps={past.focusProps}
        lens={reachLens}
        ratingLens={ratingLens}
        originBase={origin?.baseName ?? null}
        // The plan-level conflict, as the readout's verdict line (it was a card above the matrix).
        verdict={conflict?.line ?? null}
        onVerdictAction={onVerdictAction}
        popover={popover}
        onPopoverChange={onPopoverChange}
      />
    </>
  );
}

ShellLensBar.propTypes = {
  operationsShown: PropTypes.bool.isRequired,
  reachLens: PropTypes.shape({}),
  ratingLens: PropTypes.shape({}),
  sentinelRef: PropTypes.func.isRequired,
  stuck: PropTypes.bool.isRequired,
  past: PropTypes.shape({
    hidden: PropTypes.bool,
    attachLens: PropTypes.func,
    focusProps: PropTypes.shape({ onFocus: PropTypes.func, onBlur: PropTypes.func }),
  }).isRequired,
  origin: PropTypes.shape({ baseName: PropTypes.string }),
  conflict: PropTypes.shape({
    line: PropTypes.shape({
      lead: PropTypes.string.isRequired,
      text: PropTypes.string.isRequired,
      action: PropTypes.shape({
        kind: PropTypes.string.isRequired,
        id: PropTypes.string.isRequired,
        label: PropTypes.string.isRequired,
      }),
      announce: PropTypes.string.isRequired,
    }),
  }),
  onVerdictAction: PropTypes.func.isRequired,
  popover: PropTypes.oneOf(['drive', 'rating']),
  onPopoverChange: PropTypes.func.isRequired,
};
