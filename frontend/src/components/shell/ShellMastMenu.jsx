import React from 'react';
import PropTypes from 'prop-types';
import MastheadMenu from '../MastheadMenu.jsx';
import { warmSettingsModal } from '../../utils/settingsModalChunk.js';

/**
 * The ☰ menu (one-screen-plan.md D9, D14), one mount at every width: Settings, Change home postcode, Guide,
 * Operations (an admin's only: `App` hands over {@code onOpenOperations} for no one else, so Pro and Lite get no row
 * at all) and Sign out. Every row takes the dialogs down first ({@code closeShellLayers}, the settings dialog is a
 * sibling of this shell) and the menu hands focus to its button before the handler runs, so what the row opens
 * records the button as its opener.
 */
export default function ShellMastMenu({
  isMobile, mastMenuOpen, setMastMenuOpen, setLensPopover, menuBtnRef, healthStatusLine, closeShellLayers,
  onOpenSettings, onSetPostcode, onSignOut, origin, setOrigin, guideScreenPage, toggleGuide, guide, guideDockShown,
  onOpenOperations, operationsPane,
}) {
  return (
    <MastheadMenu
      open={mastMenuOpen}
      onOpenChange={(next) => {
        // The lens popover sits under the masthead in the stacking order, so a press on the masthead cannot reach its catcher.
        if (next) setLensPopover(null);
        setMastMenuOpen(next);
      }}
      buttonRef={menuBtnRef}
      // The phone has no inline pill: the admin's status reading lives in the menu there. Wider screens draw the pill.
      statusLine={isMobile ? healthStatusLine : null}
      onSettings={() => { closeShellLayers(); onOpenSettings?.(); }}
      onChangePostcode={() => {
        closeShellLayers();
        (onSetPostcode ?? onOpenSettings)?.(() => menuBtnRef.current);
      }}
      onSignOut={onSignOut}
      onWarmSettings={warmSettingsModal}
      // The away origin is named by the masthead's "Today at Keswick" / "At Keswick" and undone from here, at every width
      // (Fell F5c: the desktop's old ⌂ went with the tick line).
      onGoHome={origin ? () => { closeShellLayers(); setOrigin?.(null); } : undefined}
      awayFrom={origin ? (origin.baseName ?? null) : null}
      onGuide={guideScreenPage ? toggleGuide : undefined}
      guideOpen={guide.open}
      guideControls={guideDockShown ? 'wf-guide-dock' : undefined}
      onOperations={onOpenOperations && operationsPane != null
        ? () => { closeShellLayers(); onOpenOperations(); }
        : undefined}
    />
  );
}

ShellMastMenu.propTypes = {
  isMobile: PropTypes.bool.isRequired,
  mastMenuOpen: PropTypes.bool.isRequired,
  setMastMenuOpen: PropTypes.func.isRequired,
  setLensPopover: PropTypes.func.isRequired,
  menuBtnRef: PropTypes.object.isRequired,
  healthStatusLine: PropTypes.node,
  closeShellLayers: PropTypes.func.isRequired,
  onOpenSettings: PropTypes.func.isRequired,
  onSetPostcode: PropTypes.func,
  onSignOut: PropTypes.func.isRequired,
  origin: PropTypes.object,
  setOrigin: PropTypes.func,
  guideScreenPage: PropTypes.string,
  toggleGuide: PropTypes.func.isRequired,
  guide: PropTypes.object.isRequired,
  guideDockShown: PropTypes.bool.isRequired,
  onOpenOperations: PropTypes.func,
  operationsPane: PropTypes.node,
};
