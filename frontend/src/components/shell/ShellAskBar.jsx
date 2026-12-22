import React from 'react';
import PropTypes from 'prop-types';
import { ASK_PROMPT } from '../../utils/askModel.js';
import AskBar from '../ask/AskBar.jsx';
import AskUpsellPopover from '../ask/AskUpsell.jsx';
import { askDoorPropType } from './shellAskPropTypes.js';
import { warmAskSheet } from './shellChunks.js';

/**
 * The phone's Ask bar, and the Lite upsell popover above it.
 *
 * @param {object} props
 * @param {object} props.askDoor what every Ask door shares (`shellAskPropTypes.js`)
 * @param {?string} props.askEntry the entry that opens the sheet, or null; this draws its `'bar'` form
 * @param {?string} props.askEntryKind which entry the upsell hangs from
 * @param {boolean} props.askSheetShown
 * @param {function} props.openAskSheet
 */
export default function ShellAskBar({
  askDoor, askEntry, askEntryKind, askSheetShown, openAskSheet,
}) {
  const {
    askLocked, askBlocked, askUpsellOpen, askUpsellId, askUpsellRootRef, askTriggerRef, onAskTriggerKeyDown,
    toggleAskUpsell, closeAskUpsell, isForeignDialogOpen,
  } = askDoor;
  return (
    <>
      {/* Ask PhotoCast. The phone's bar is `position: fixed` and sits BELOW every `Modal` (z-50) and
          the sheet's scrim; the sheet is a `BottomSheet`, portalled to <body>. Both are drawn only
          where `askEntry` says (plan §2.6). */}
      {askEntry === 'bar' && (
        <AskBar
          prompt={ASK_PROMPT}
          disabled={askBlocked}
          locked={askLocked}
          expanded={askSheetShown}
          upsellOpen={askUpsellOpen}
          upsellId={askUpsellId}
          onKeyDown={askUpsellOpen ? onAskTriggerKeyDown : undefined}
          onOpen={askLocked ? toggleAskUpsell : openAskSheet}
          onWarm={askLocked ? undefined : warmAskSheet}
          buttonRef={askTriggerRef}
        />
      )}
      {/* ...and the bar's upsell, a fixed popover above it (same stacking tier as the bar, below `Modal`). */}
      {askUpsellOpen && askEntryKind === 'bar' && (
        <AskUpsellPopover
          id={askUpsellId}
          rootRef={askUpsellRootRef}
          triggerRef={askTriggerRef}
          placement="bar"
          onClose={() => closeAskUpsell({ restoreFocus: true })}
          onFocusAway={() => closeAskUpsell({ restoreFocus: false })}
          foreignOpen={isForeignDialogOpen}
        />
      )}
    </>
  );
}

ShellAskBar.propTypes = {
  askDoor: askDoorPropType.isRequired,
  askEntry: PropTypes.string,
  askEntryKind: PropTypes.string,
  askSheetShown: PropTypes.bool.isRequired,
  openAskSheet: PropTypes.func.isRequired,
};
