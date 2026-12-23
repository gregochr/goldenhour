import React from 'react';
import PropTypes from 'prop-types';
import ShellMasthead from './ShellMasthead.jsx';
import ShellMastLight from './ShellMastLight.jsx';
import ShellMastMenu from './ShellMastMenu.jsx';

/** The masthead with its light row and menu. */
export default function ShellMastheadBlock({ isMobile, map, layers, stackedOverLayer, p, view, askUi, data, lightShown, entry, guide }) {
  const { findOffered, openFind } = map;
  const {
    searchSeed, lightPopOpen, setLensPopover, setLightPopOpen, closeShellLayers, menuBtnRef, mastMenuOpen,
    setMastMenuOpen,
  } = layers;
  const {
    healthDot, healthPill, light, onSetPostcode, onOpenSettings, healthStatusLine, onSignOut, onOpenOperations,
    operationsPane,
  } = p;
  const { mapOpen } = view;
  const { askFields } = askUi;
  const { awayLight, homePlace, setOrigin, origin } = data;
  const { guideScreenPage, toggleGuide, guideDockShown } = entry;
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
  map: PropTypes.any,
  layers: PropTypes.any,
  stackedOverLayer: PropTypes.any,
  p: PropTypes.any,
  view: PropTypes.any,
  askUi: PropTypes.any,
  data: PropTypes.any,
  lightShown: PropTypes.any,
  entry: PropTypes.any,
  guide: PropTypes.any,
};
