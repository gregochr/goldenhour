import React from 'react';
import PropTypes from 'prop-types';
import ShellMasthead from './ShellMasthead.jsx';
import ShellMastLight from './ShellMastLight.jsx';
import ShellMastMenu from './ShellMastMenu.jsx';

/** The masthead with its light row and menu. */
export default function ShellMastheadBlock({
    isMobile, findOffered, openFind, searchSeed, stackedOverLayer, healthDot, healthPill, mapOpen, askFields, light,
    awayLight, homePlace, lightPopOpen, lightShown, setLensPopover, setLightPopOpen, closeShellLayers, onSetPostcode,
    onOpenSettings, menuBtnRef, mastMenuOpen, setMastMenuOpen, healthStatusLine, onSignOut, setOrigin,
    guideScreenPage, toggleGuide, guide, guideDockShown, onOpenOperations, operationsPane,
  }) {
  return (
    <>
      <ShellMasthead
        isMobile={isMobile} findOffered={findOffered} openFind={openFind} searchOpen={searchSeed != null || stackedOverLayer}
        healthDot={healthDot} healthPill={healthPill} askRoom={!mapOpen && askFields}
        light={(
            <ShellMastLight
              light={light} awayLight={awayLight} origin={origin} homePlace={homePlace} phone={isMobile}
              isMobile={isMobile} lightPopOpen={lightPopOpen} lightShown={lightShown}
              setLensPopover={setLensPopover} setLightPopOpen={setLightPopOpen} findOffered={findOffered}
              openFind={openFind} closeShellLayers={closeShellLayers} onSetPostcode={onSetPostcode}
              onOpenSettings={onOpenSettings} searchOpen={searchSeed != null || stackedOverLayer}
              menuBtnRef={menuBtnRef}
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

      {/* ⚠️ THE RAIL FOOTER IS GONE: `PlanOriginChip` and the "Home not set" line are the tick line's origin button and its
          empty state, and "Edit reach" is the ⚙ it already opened. The forecast's AGE is the This week `?` panel's note
          ("Last forecast run 6h ago", strip-back-plan.md SB1), and the strip's movers line keeps its own age beside the
          movement it explains: never a bare second age on the page. */}

    </>
  );
}

ShellMastheadBlock.propTypes = {
  isMobile: PropTypes.any,
  findOffered: PropTypes.any,
  openFind: PropTypes.any,
  searchSeed: PropTypes.any,
  stackedOverLayer: PropTypes.any,
  healthDot: PropTypes.any,
  healthPill: PropTypes.any,
  mapOpen: PropTypes.any,
  askFields: PropTypes.any,
  light: PropTypes.any,
  awayLight: PropTypes.any,
  homePlace: PropTypes.any,
  lightPopOpen: PropTypes.any,
  lightShown: PropTypes.any,
  setLensPopover: PropTypes.any,
  setLightPopOpen: PropTypes.any,
  closeShellLayers: PropTypes.any,
  onSetPostcode: PropTypes.any,
  onOpenSettings: PropTypes.any,
  menuBtnRef: PropTypes.any,
  mastMenuOpen: PropTypes.any,
  setMastMenuOpen: PropTypes.any,
  healthStatusLine: PropTypes.any,
  onSignOut: PropTypes.any,
  setOrigin: PropTypes.any,
  guideScreenPage: PropTypes.any,
  toggleGuide: PropTypes.any,
  guide: PropTypes.any,
  guideDockShown: PropTypes.any,
  onOpenOperations: PropTypes.any,
  operationsPane: PropTypes.any,
};
