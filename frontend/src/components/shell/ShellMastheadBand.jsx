import React from 'react';
import PropTypes from 'prop-types';
import ShellMasthead from './ShellMasthead.jsx';
import ShellMastLight from './ShellMastLight.jsx';
import ShellMastMenu from './ShellMastMenu.jsx';

/**
 * The shell's masthead with its two controlled rows built in: today's light and the ☰ menu, handed to
 * {@code ShellMasthead} as nodes (`shell-app-split-plan.md` F7). The shell owns every state it shows, and decides
 * whether the Ask field is drawn here.
 */
export default function ShellMastheadBand({
  isMobile, findOffered, openFind, searchOpen, healthDot, healthPill, askRoom, light, awayLight, origin, setOrigin,
  homePlace, lightPopOpen, lightShown, setLightPopOpen, setLensPopover, closeShellLayers, onSetPostcode,
  onOpenSettings, onSignOut, menuBtnRef, mastMenuOpen, setMastMenuOpen, healthStatusLine, guideScreenPage,
  toggleGuide, guide, guideDockShown, onOpenOperations, operationsPane,
}) {
  return (
    <ShellMasthead
      isMobile={isMobile} findOffered={findOffered} openFind={openFind} searchOpen={searchOpen}
      healthDot={healthDot} healthPill={healthPill} askRoom={askRoom}
      light={(
        <ShellMastLight
          light={light} awayLight={awayLight} origin={origin} homePlace={homePlace} phone={isMobile}
          isMobile={isMobile} lightPopOpen={lightPopOpen} lightShown={lightShown}
          setLensPopover={setLensPopover} setLightPopOpen={setLightPopOpen} findOffered={findOffered}
          openFind={openFind} closeShellLayers={closeShellLayers} onSetPostcode={onSetPostcode}
          onOpenSettings={onOpenSettings} searchOpen={searchOpen} menuBtnRef={menuBtnRef}
        />
      )}
      menu={(
        <ShellMastMenu
          isMobile={isMobile} mastMenuOpen={mastMenuOpen} setMastMenuOpen={setMastMenuOpen}
          setLensPopover={setLensPopover} menuBtnRef={menuBtnRef} healthStatusLine={healthStatusLine}
          closeShellLayers={closeShellLayers} onOpenSettings={onOpenSettings} onSetPostcode={onSetPostcode}
          onSignOut={onSignOut} origin={origin} setOrigin={setOrigin} guideScreenPage={guideScreenPage}
          toggleGuide={toggleGuide} guide={guide} guideDockShown={guideDockShown}
          onOpenOperations={onOpenOperations} operationsPane={operationsPane}
        />
      )}
    />
  );
}

ShellMastheadBand.propTypes = {
  isMobile: PropTypes.bool.isRequired,
  findOffered: PropTypes.bool.isRequired,
  openFind: PropTypes.func.isRequired,
  searchOpen: PropTypes.bool.isRequired,
  healthDot: PropTypes.node,
  healthPill: PropTypes.node,
  askRoom: PropTypes.node,
  light: PropTypes.object,
  awayLight: PropTypes.object,
  origin: PropTypes.object,
  setOrigin: PropTypes.func,
  homePlace: PropTypes.string,
  lightPopOpen: PropTypes.bool.isRequired,
  lightShown: PropTypes.bool.isRequired,
  setLightPopOpen: PropTypes.func.isRequired,
  setLensPopover: PropTypes.func.isRequired,
  closeShellLayers: PropTypes.func.isRequired,
  onSetPostcode: PropTypes.func,
  onOpenSettings: PropTypes.func.isRequired,
  onSignOut: PropTypes.func.isRequired,
  menuBtnRef: PropTypes.object.isRequired,
  mastMenuOpen: PropTypes.bool.isRequired,
  setMastMenuOpen: PropTypes.func.isRequired,
  healthStatusLine: PropTypes.node,
  guideScreenPage: PropTypes.string,
  toggleGuide: PropTypes.func.isRequired,
  guide: PropTypes.object.isRequired,
  guideDockShown: PropTypes.bool.isRequired,
  onOpenOperations: PropTypes.func,
  operationsPane: PropTypes.node,
};
