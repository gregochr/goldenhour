import React, { useRef } from 'react';
import PropTypes from 'prop-types';
import BottomSheet from './BottomSheet.jsx';
import LensSegment from './LensSegment.jsx';
import { GuideWhy } from './guide/GuideLink.jsx';
import { REACH_TIERS } from '../utils/reachLens.js';
import { RATING_FLOORS } from '../utils/ratingLens.js';

/** What a Lite reader is told where the drive control would be: the Pro door's words (no link, no "upgrade"). */
export const DRIVE_UPSELL_BODY = 'Pro filters every window by how long you would drive from home.';

/**
 * The drive group: the segmented tiers, or a Lite reader's pill and worded upsell inline (never a second dialog). The guide
 * door opens the guide, then closes the sheet, for the same reason, and hands focus back to the lens button.
 */
function DriveGroup({
  lens, originBase, onClose, returnFocus,
}) {
  const caption = originBase ? `Drive from ${originBase}` : 'Drive from home';
  if (!lens.locked) {
    return (
      <LensSegment
        id="window-first-lens-tiers"
        groupTestId="window-first-lens-controls"
        label={caption}
        options={REACH_TIERS}
        value={lens.tierId}
        onSelect={lens.selectTier}
      />
    );
  }
  return (
    <div className="wf-lens-group" data-testid="window-first-lens-controls">
      <span className="wf-lens-k">
        {caption}
        {' '}
        <span className="wf-lens-pro">Pro</span>
      </span>
      <p className="wf-lens-sheet-upsell" data-testid="window-first-lens-upsell-body">{DRIVE_UPSELL_BODY}</p>
      <GuideWhy section="lens" returnFocus={returnFocus} onOpened={onClose} />
    </div>
  );
}

DriveGroup.propTypes = {
  lens: PropTypes.shape({
    tierId: PropTypes.string.isRequired,
    locked: PropTypes.bool.isRequired,
    selectTier: PropTypes.func.isRequired,
  }).isRequired,
  originBase: PropTypes.string,
  onClose: PropTypes.func.isRequired,
  returnFocus: PropTypes.func.isRequired,
};

/**
 * The phone's filter sheet, behind the lens's one button: the drive and rating groups, "today only" and "Back to". A choice
 * applies at once and the sheet stays open. A dialog by the shell's rules (Back and Escape close it, `closeShellLayers`
 * takes it down), so it is mounted beside the lens, never inside it: React's focus and key events bubble through a portal
 * to the lens's handlers.
 *
 * @param {object} props
 * @param {boolean} props.open whether the sheet is up
 * @param {function} props.onClose closes it
 * @param {object} props.lens the value from {@code useReachLens}
 * @param {object} props.ratingLens the value from {@code useRatingLens}
 * @param {?string} [props.originBase] the away origin's base town, or null at home
 * @param {function(): ?HTMLElement} props.returnFocus where focus goes when the sheet or the guide closes: the lens button,
 *   or what stands in for it
 */
export default function WindowFirstLensSheet({
  open, onClose, lens, ratingLens, originBase = null, returnFocus,
}) {
  const bodyRef = useRef(null);
  const { defaultTier, overridden, resetToDefault } = lens;
  // "Back to" unmounts on the press, so focus moves to the tier it returns to before it goes.
  const reset = () => {
    bodyRef.current?.querySelector(`[data-testid="window-first-lens-tiers-option"][data-option="${defaultTier.id}"]`)
      ?.focus({ preventScroll: true });
    resetToDefault();
  };
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      label="Drive and rating"
      back="close"
      closeOnEscape
      restoreFallback={returnFocus}
      header={<h2 className="wf-lens-sheet-title">Drive and rating</h2>}
    >
      <div ref={bodyRef} className="wf-lens-sheet" data-testid="window-first-lens-sheet">
        <DriveGroup lens={lens} originBase={originBase} onClose={onClose} returnFocus={returnFocus} />
        <LensSegment
          id="window-first-lens-floors"
          groupTestId="window-first-lens-rating"
          segClassName="wf-seg-rating"
          label="Rated"
          options={RATING_FLOORS}
          value={ratingLens.floorId}
          onSelect={ratingLens.selectFloor}
        />
        {overridden && (
          <div className="wf-lens-sheet-override">
            <span className="wf-lens-stick">today only</span>
            <button type="button" className="wf-lens-reset" data-testid="window-first-lens-reset" onClick={reset}>
              {`Back to ${defaultTier.label}`}
            </button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

WindowFirstLensSheet.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  lens: PropTypes.shape({
    tierId: PropTypes.string.isRequired,
    defaultTier: PropTypes.shape({ id: PropTypes.string.isRequired, label: PropTypes.string.isRequired }).isRequired,
    overridden: PropTypes.bool.isRequired,
    locked: PropTypes.bool.isRequired,
    selectTier: PropTypes.func.isRequired,
    resetToDefault: PropTypes.func.isRequired,
  }).isRequired,
  ratingLens: PropTypes.shape({
    floorId: PropTypes.string.isRequired,
    selectFloor: PropTypes.func.isRequired,
  }).isRequired,
  originBase: PropTypes.string,
  returnFocus: PropTypes.func.isRequired,
};
