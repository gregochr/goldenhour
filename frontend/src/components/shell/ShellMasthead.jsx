import React from 'react';
import PropTypes from 'prop-types';
import BrandLockup from '../shared/BrandLockup.jsx';
import { MastheadFind, MastheadFindField } from '../MastheadFind.jsx';

/**
 * The shell's masthead (`shell-app-split-plan.md` W13): the lit band, with the phone's one line or the wide row. The
 * shell wraps it and owns every state it shows. {@code ShellMastheadBand} hands in the light row and the ☰ menu as
 * nodes, and the shell's Ask field comes with them: both arms put the three in their own places, and the light keeps its
 * place across the two so a resize does not remount it.
 *
 * <p>The lit band. Three lines in a column, not one row: the lockup and its controls, then today's light as a
 * gradient, then the row that labels it. The band's own surface and its zero bottom padding live on `.wf-mast` in
 * index.css — the time row supplies the bottom space, and a media query is a selector, so no inline style can reach
 * it.
 */
export default function ShellMasthead({
  isMobile, findOffered, openFind, searchOpen, light, menu, healthDot, healthPill, askRoom,
}) {
  return (
    <div
      data-testid="window-first-masthead"
      className="wf-mast border-b border-line"
    >
      {/* Today's light (Fell F5c) is a part of the brand row at every width: {@code ShellMastheadBand} hands it HOME's light and the AWAY
          origin's, and it draws one (the away light while away; an away origin with no light shows its label alone,
          never home's times). The same component draws the phone's stacked button and the wide statement. */}
      {isMobile ? (
        // The phone's one line (screen-spec.md section 4): the compact wordmark, today's sunrise over sunset, then ⌕ Find,
        // the admin's status dot and the ☰ menu. The away origin is named by the light's caption and by the lens caption,
        // and undone from the ☰ menu. Every width above 639px takes the arm below.
        <div className="wf-mast-row" data-testid="window-first-mast-row">
          <BrandLockup variant="compact" />
          {light}
          <div className="wf-mast-right">
            {findOffered && (
              <MastheadFind onOpen={openFind} searchOpen={searchOpen} />
            )}
            {healthDot}
            {menu}
          </div>
        </div>
      ) : (
      <div className="wf-mast-wide" data-testid="window-first-mast-row-wide">
        <BrandLockup variant="masthead" />
        {light}
        {/* Then (right) the Find field and the Ask field, the admin's health pill and the ☰ menu (D14). Settings, the
            guide, Plan from home again and Sign out are the menu's rows. The Ask field is drawn here while the screen
            shows and in the map view's header while the view is open. */}
        <div className="wf-mast-tools flex flex-1 min-w-0 items-center justify-end gap-2">
          {findOffered && (
            <MastheadFindField onOpen={openFind} searchOpen={searchOpen} />
          )}
          {healthPill}
          <div className="wf-mast-askwrap" data-testid="masthead-ask-room">{askRoom}</div>
          {menu}
        </div>
      </div>
      )}
    </div>
  );
}

ShellMasthead.propTypes = {
  isMobile: PropTypes.bool.isRequired,
  findOffered: PropTypes.bool.isRequired,
  openFind: PropTypes.func.isRequired,
  searchOpen: PropTypes.bool.isRequired,
  light: PropTypes.node.isRequired,
  menu: PropTypes.node.isRequired,
  healthDot: PropTypes.node,
  healthPill: PropTypes.node,
  askRoom: PropTypes.node,
};
