import React from 'react';
import PropTypes from 'prop-types';
import { ASK_PROMPT } from '../../utils/askModel.js';
import AskField from '../ask/AskField.jsx';
import AskUpsellPopover from '../ask/AskUpsell.jsx';
import { ASK_DOCK_ID } from '../ask/askIds.js';
import { askDoorPropType } from './shellAskPropTypes.js';
import { warmAskDock, warmAskSheet } from './shellChunks.js';

/**
 * The Ask entry fields and the Lite upsell popover: one set, drawn in the masthead while the screen is showing and in
 * the map view's header while the view is open (the masthead is inert behind it). Never both; the shell chooses.
 *
 * @param {object} props
 * @param {object} props.askDoor what every Ask door shares (`shellAskPropTypes.js`)
 * @param {?string} props.askEntry the entry that opens the sheet, or null; this draws its `'field'` form
 * @param {?string} props.askDockEntry the entry that opens the dock, or null
 * @param {?string} props.askEntryKind which entry the upsell hangs from; the bar's is drawn by `ShellAskBar`
 * @param {string} props.askSurface the band by width
 * @param {number} props.askFieldWidth the dock field's width
 * @param {boolean} props.askSheetShown
 * @param {boolean} props.askDockShown
 * @param {function} props.openAskSheet
 * @param {function} props.openAskDock
 */
export default function ShellAskFields({
  askDoor, askEntry, askDockEntry, askEntryKind, askSurface, askFieldWidth, askSheetShown, askDockShown,
  openAskSheet, openAskDock,
}) {
  const {
    askLocked, askBlocked, askUpsellOpen, askUpsellId, askUpsellRootRef, askTriggerRef, onAskTriggerKeyDown,
    toggleAskUpsell, closeAskUpsell, isForeignDialogOpen,
  } = askDoor;
  return (
    <>
      {askEntry === 'field' && (
        <AskField
          width={260}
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
      {/* From 1024px the same field opens the DOCK, and says so: no popup-dialog claim, a pointer at the
          dock while it is open, and the `/` key cap only where there is room for it (the 340px form,
          from 1180px). `controls` is what takes the dialog claim off (see `AskField`). */}
      {askDockEntry && (
        <AskField
          width={askFieldWidth}
          showKeyHint={askSurface === 'wide'}
          keyShortcut
          prompt={ASK_PROMPT}
          disabled={askBlocked}
          locked={askLocked}
          expanded={askDockShown}
          controls={ASK_DOCK_ID}
          upsellOpen={askUpsellOpen}
          upsellId={askUpsellId}
          onKeyDown={askUpsellOpen ? onAskTriggerKeyDown : undefined}
          onOpen={askLocked ? toggleAskUpsell : openAskDock}
          onWarm={askLocked ? undefined : warmAskDock}
          buttonRef={askTriggerRef}
        />
      )}
      {askUpsellOpen && askEntryKind !== 'bar' && (
        <AskUpsellPopover
          id={askUpsellId}
          rootRef={askUpsellRootRef}
          triggerRef={askTriggerRef}
          placement="field"
          onClose={() => closeAskUpsell({ restoreFocus: true })}
          onFocusAway={() => closeAskUpsell({ restoreFocus: false })}
          foreignOpen={isForeignDialogOpen}
        />
      )}
    </>
  );
}

ShellAskFields.propTypes = {
  askDoor: askDoorPropType.isRequired,
  askEntry: PropTypes.string,
  askDockEntry: PropTypes.string,
  askEntryKind: PropTypes.string,
  askSurface: PropTypes.string.isRequired,
  askFieldWidth: PropTypes.number.isRequired,
  askSheetShown: PropTypes.bool.isRequired,
  askDockShown: PropTypes.bool,
  openAskSheet: PropTypes.func.isRequired,
  openAskDock: PropTypes.func.isRequired,
};
