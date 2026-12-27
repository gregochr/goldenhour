import React from 'react';
import PropTypes from 'prop-types';
import { ASK_PROMPT } from '../../utils/askModel.js';
import AskBar from '../ask/AskBar.jsx';
import AskUpsellPopover from '../ask/AskUpsell.jsx';
import { askDoorPropType } from './shellAskPropTypes.js';
import { warmAskSheet } from './shellChunks.js';

/**
 * The phone's Ask bar. The shell decides whether it is drawn, so that React removes it with the shell's own children
 * (`shell-app-split-plan.md` §4).
 *
 * @param {object} props
 * @param {object} props.askDoor what every Ask door shares (`shellAskPropTypes.js`)
 * @param {boolean} props.askSheetShown
 * @param {function} props.openAskSheet
 */
export default function ShellAskBar({ askDoor, askSheetShown, openAskSheet }) {
  const {
    askLocked, askBlocked, askUpsellOpen, askUpsellId, askTriggerRef, onAskTriggerKeyDown, toggleAskUpsell,
  } = askDoor;
  return (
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
  );
}

ShellAskBar.propTypes = {
  askDoor: askDoorPropType.isRequired,
  askSheetShown: PropTypes.bool.isRequired,
  openAskSheet: PropTypes.func.isRequired,
};

/**
 * The bar's Lite upsell, a fixed popover above it (same stacking tier as the bar, below `Modal`). Mounted by the shell
 * while it is open, like the bar.
 *
 * @param {object} props
 * @param {object} props.askDoor what every Ask door shares (`shellAskPropTypes.js`)
 */
export function ShellAskBarUpsell({ askDoor }) {
  const {
    askUpsellId, askUpsellRootRef, askTriggerRef, closeAskUpsell, isForeignDialogOpen,
  } = askDoor;
  return (
    <AskUpsellPopover
      id={askUpsellId}
      rootRef={askUpsellRootRef}
      triggerRef={askTriggerRef}
      placement="bar"
      onClose={() => closeAskUpsell({ restoreFocus: true })}
      onFocusAway={() => closeAskUpsell({ restoreFocus: false })}
      foreignOpen={isForeignDialogOpen}
    />
  );
}

ShellAskBarUpsell.propTypes = {
  askDoor: askDoorPropType.isRequired,
};
