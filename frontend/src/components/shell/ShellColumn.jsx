import React from 'react';
import PropTypes from 'prop-types';
import ShellMastheadBlock from './ShellMastheadBlock.jsx';
import ShellLensBar from './ShellLensBar.jsx';
import ShellScreenBody from './ShellScreenBody.jsx';

/** The screen's column: masthead, lens and body. */
export default function ShellColumn({
    mapOpen, operationsShown, dockedRow, WRAP_MAX_WIDTH, isMobile, map, layers, stackedOverLayer, p, view, askUi,
    data, lightShown, entry, guide, reachLens, ratingLens, lensSentinelRef, lensStuck, lensPast, conflict,
    applyConflictAction, lensPopover, setLensPopover, dimmed, sheet, lens, age, feed, openFurtherAhead, derived,
    doors, NO_FORECAST_DATES, ahead, NO_MAP_DOOR, controls, guideModal, pendingSlow, goToPlan,
  }) {
  return (
    <>
      <div
        className="wf-shell-col"
        // While the map view is open the screen and the masthead behind it are INERT (one-screen-plan.md D1): the same
        // isolation an `aria-modal` would give, without the three things that need the view NOT to be a modal
        // (`MapScreen`'s doc). Never the dock column, the AskBar or the `<body>` portals.
        inert={mapOpen}
        // Operations covers the whole screen (D9): the masthead and the screen are `hidden`, not just inert, so nothing
        // behind it is reachable by Tab or a screen reader. They stay mounted, so the screen keeps its scroll.
        hidden={operationsShown}
        // Docked, the column is a flex item that takes what the dock leaves, up to the one width the
        // masthead and the panel inside it share. Undocked it is a block and the two wrappers cap
        // themselves, exactly as before.
        style={dockedRow ? { maxWidth: WRAP_MAX_WIDTH } : undefined}
        data-testid="window-first-shell-col"
      >
      {/* The masthead, wrapped at `WRAP_MAX_WIDTH`. The screen's column below shares that same width, so the two never
          drift apart; below `sm` (640px) `<main>`'s own padding is the only difference (`App.test.jsx` covers it). */}
      <div
        className="mx-auto w-full"
        style={{ maxWidth: WRAP_MAX_WIDTH }}
      >
      <ShellMastheadBlock
        isMobile={isMobile} map={map} layers={layers} stackedOverLayer={stackedOverLayer} p={p} view={view}
        askUi={askUi} data={data} lightShown={lightShown} entry={entry} guide={guide}
      />

      </div>

      {/* The screen's column: the SAME `WRAP_MAX_WIDTH` and centring as the masthead (O-17, owner decision 2026-09-03:
          full-bleed read as broken because the masthead stopped at the content column while a panel carried on to the
          window edge). One width, so the masthead and the screen can never drift apart. The map is not in this column:
          it is the fixed view `MapScreen`, drawn after it. No height is computed anywhere in this chain. */}
      <div
        className="mx-auto w-full"
        style={{ maxWidth: WRAP_MAX_WIDTH }}
      >

      <ShellLensBar
        operationsShown={operationsShown}
        reachLens={reachLens}
        ratingLens={ratingLens}
        sentinelRef={lensSentinelRef}
        stuck={lensStuck}
        past={lensPast}
        origin={origin}
        conflict={conflict}
        onVerdictAction={applyConflictAction}
        popover={lensPopover}
        onPopoverChange={setLensPopover}
      />

      {/* The screen's column: This week, then Further ahead. There is no tab panel and no hidden state any more: the
          screen is always the page, and the map view and Operations cover it (inert, or `hidden` on the column). */}
      <div
        data-testid="window-first-pane"
        className={`wf-body flex flex-col${dimmed}`}
      >
        {/* Your places (F4, D15): the reader's own bookmarked places and areas as ONE line of text ABOVE This week, a
            sibling of the section and not inside it (so it is not under the heading's aria-labelledby): it is independent
            of the plan, and under the heading it read as tied to the days (screen-spec.md D15, 2026-12-19). Or the
            one-time hint that teaches bookmarking (a Lite reader's carries the Pro pill). Renders nothing for anyone else. */}
      <ShellScreenBody
        p={p} data={data} sheet={sheet} map={map} layers={layers} lens={lens} isMobile={isMobile} age={age}
        feed={feed} openFurtherAhead={openFurtherAhead} derived={derived} doors={doors}
        NO_FORECAST_DATES={NO_FORECAST_DATES} ahead={ahead} NO_MAP_DOOR={NO_MAP_DOOR} controls={controls}
        stackedOverLayer={stackedOverLayer} guideModal={guideModal} pendingSlow={pendingSlow} goToPlan={goToPlan}
      />
      </div>

      </div>
      </div>

      {/* OPERATIONS (one-screen-plan.md D9): an admin-only full-screen view, open exactly while the page's address says
          `#manage...` (`App` reads it and hands {@code operationsOpen}). The column above is `hidden` while it stands, so
          nothing behind it is reachable. Mounted only while open: the pane reads the hash when it mounts, and releasing
          it stops its list polls. Never a Back layer: its own hashes already give Back, and registering a `#manage`
          panel with the dialog history is banned (`plan-tab.md`, 'Back'). */}

    </>
  );
}

ShellColumn.propTypes = {
  mapOpen: PropTypes.any,
  operationsShown: PropTypes.any,
  dockedRow: PropTypes.any,
  WRAP_MAX_WIDTH: PropTypes.any,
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
  reachLens: PropTypes.any,
  ratingLens: PropTypes.any,
  lensSentinelRef: PropTypes.any,
  lensStuck: PropTypes.any,
  lensPast: PropTypes.any,
  conflict: PropTypes.any,
  applyConflictAction: PropTypes.any,
  lensPopover: PropTypes.any,
  setLensPopover: PropTypes.any,
  dimmed: PropTypes.any,
  sheet: PropTypes.any,
  lens: PropTypes.any,
  age: PropTypes.any,
  feed: PropTypes.any,
  openFurtherAhead: PropTypes.any,
  derived: PropTypes.any,
  doors: PropTypes.any,
  NO_FORECAST_DATES: PropTypes.any,
  ahead: PropTypes.any,
  NO_MAP_DOOR: PropTypes.any,
  controls: PropTypes.any,
  guideModal: PropTypes.any,
  pendingSlow: PropTypes.any,
  goToPlan: PropTypes.any,
};
