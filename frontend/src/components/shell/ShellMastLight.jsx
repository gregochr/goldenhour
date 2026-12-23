import React from 'react';
import PropTypes from 'prop-types';
import MastheadToday from '../MastheadToday.jsx';

/**
 * The shell's light row (`shell-app-split-plan.md` W13): today's light, drawn in the brand row (Fell F5c). The nudge's
 * route into settings goes through {@link closeShellLayers}, exactly as the ☰ menu's rows do, and "Times for another
 * place" opens Find.
 */
export default function ShellMastLight({
  light, awayLight, origin, homePlace, phone, isMobile, lightPopOpen, lightShown, setLensPopover, setLightPopOpen,
  findOffered, openFind, closeShellLayers, onSetPostcode, onOpenSettings, searchOpen, menuBtnRef,
}) {
  return (
    <MastheadToday
      light={light}
      awayLight={awayLight}
      origin={origin ?? null}
      homePlace={homePlace}
      phone={phone}
      popoverOpen={lightPopOpen && isMobile && lightShown}
      onPopoverOpenChange={(next) => {
        if (next) setLensPopover(null);
        setLightPopOpen(next);
      }}
      onOpenSearch={findOffered ? openFind : undefined}
      // The cog's rule: with a sheet open this row keeps its tab stops, so the nudge takes the dialogs down first or
      // settings would open OVER the sheet. The arguments are FORWARDED, whatever they are.
      onSetPostcode={(...args) => {
        closeShellLayers();
        (onSetPostcode ?? onOpenSettings)?.(...args);
      }}
      // Out of the tab order while the anchored search panel covers this row, or a sheet layer makes Find refuse.
      searchOpen={searchOpen}
      // The nudge can leave the row on a saved postcode: focus lands on ☰, never <body>.
      fallbackFocus={() => menuBtnRef.current}
    />
  );
}

ShellMastLight.propTypes = {
  light: PropTypes.object,
  awayLight: PropTypes.object,
  origin: PropTypes.object,
  homePlace: PropTypes.string,
  phone: PropTypes.bool.isRequired,
  isMobile: PropTypes.bool.isRequired,
  lightPopOpen: PropTypes.bool.isRequired,
  lightShown: PropTypes.bool.isRequired,
  setLensPopover: PropTypes.func.isRequired,
  setLightPopOpen: PropTypes.func.isRequired,
  findOffered: PropTypes.bool.isRequired,
  openFind: PropTypes.func.isRequired,
  closeShellLayers: PropTypes.func.isRequired,
  onSetPostcode: PropTypes.func,
  onOpenSettings: PropTypes.func,
  searchOpen: PropTypes.bool.isRequired,
  menuBtnRef: PropTypes.object.isRequired,
};
