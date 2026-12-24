import React from 'react';
import ShellMasthead from './ShellMasthead.jsx';
import ShellMastLight from './ShellMastLight.jsx';
import ShellMastMenu from './ShellMastMenu.jsx';

export default function ProtoMasthead({
  p, brief, layers, screen, find, ask, host, sheets, isMobile, lightShown, menuBtnRef,
}) {
  const searchOpen = layers.searchSeed != null || sheets.stackedOverLayer;
  return (
    <ShellMasthead
      isMobile={isMobile} findOffered={find.findOffered} openFind={find.openFind} searchOpen={searchOpen}
      healthDot={p.healthDot} healthPill={p.healthPill} askRoom={!screen.mapOpen && ask.askFields}
      light={(
        <ShellMastLight
          light={p.light} awayLight={brief.awayLight} origin={brief.origin} homePlace={brief.homePlace} phone={isMobile}
          isMobile={isMobile} lightPopOpen={layers.lightPopOpen} lightShown={lightShown}
          setLensPopover={layers.setLensPopover} setLightPopOpen={layers.setLightPopOpen}
          findOffered={find.findOffered} openFind={find.openFind} closeShellLayers={layers.closeShellLayers}
          onSetPostcode={p.onSetPostcode} onOpenSettings={p.onOpenSettings} searchOpen={searchOpen}
          menuBtnRef={menuBtnRef}
        />
      )}
      menu={(
        <ShellMastMenu
          isMobile={isMobile} mastMenuOpen={layers.mastMenuOpen} setMastMenuOpen={layers.setMastMenuOpen}
          setLensPopover={layers.setLensPopover} menuBtnRef={menuBtnRef} healthStatusLine={p.healthStatusLine}
          closeShellLayers={layers.closeShellLayers} onOpenSettings={p.onOpenSettings} onSetPostcode={p.onSetPostcode}
          onSignOut={p.onSignOut} origin={brief.origin} setOrigin={brief.setOrigin}
          guideScreenPage={ask.guideScreenPage} toggleGuide={ask.toggleGuide} guide={host.guide}
          guideDockShown={ask.guideDockShown} onOpenOperations={p.onOpenOperations} operationsPane={p.operationsPane}
        />
      )}
    />
  );
}
