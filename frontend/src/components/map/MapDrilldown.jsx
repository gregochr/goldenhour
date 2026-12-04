import PropTypes from 'prop-types';
import { MapBestBetPanel } from './MapBestBetWhy.jsx';
import MapRegionPanel from './MapRegionPanel.jsx';
import MapWindowPanel from './MapWindowPanel.jsx';
import { EVENT_KIND } from '../../utils/mapEvents.js';
import {
  buildRegionLocationRows, windowPanelNote, shapedWindowPanelNote, shapedNoteLead, REGION_PANEL_LOCATIONS,
} from '../../utils/mapDrilldown.js';
import { regionGlossEntry } from '../../utils/regionGloss.js';
import { SubRegionActionButton, SubRegionStatusLine } from '../subregions/SubRegionActions.jsx';
import { AllDoor, RegionDoor } from '../subregions/SubRegionDoors.jsx';

/** A region the served roster has no place in (so no summary): every count is nil. */
const EMPTY_REGION_PICKS = Object.freeze({
  places: 0, allowedPlaces: 0, outsidePlaces: [], subRegions: [], pickedNames: [],
});

/**
 * The region panel's S5a-3 slots, for a shaped body: with no pick in the region, the S4 status line and the region
 * door above the sub-region list and the S4 button in the actions; with picks, the every-sub-region door under the
 * actions. One door either way. Empty for everyone else, so the panel is what it was.
 */
function buildRegionPanelSlots(regionRow, regionPicks, doorFacts) {
  if (!(regionPicks && doorFacts)) return {};
  const summary = regionPicks.get(regionRow.name) ?? EMPTY_REGION_PICKS;
  if (summary.allowedPlaces === 0 && summary.places > 0) {
    return {
      outsideSlot: (
        <>
          <SubRegionStatusLine className="wf-reg-outside-line wf-subregion-line" testId="wf-reg-panel-status-line" />
          <div className="wf-reg-door" data-testid="wf-reg-panel-door-row">
            <RegionDoor
              regionName={regionRow.name}
              places={summary.places}
              subRegionCount={summary.subRegions.length}
            />
          </div>
        </>
      ),
      actionsSlot: <SubRegionActionButton className="wf-btn wf-btn--secondary" testId="wf-reg-panel-subregion-action" />,
    };
  }
  if (summary.allowedPlaces > 0) return { footerSlot: <AllDoor {...doorFacts} /> };
  return {};
}

/**
 * The drilldown's second level: one region's own top locations (map-landing-plan.md §3 L6). The region row, the
 * level's one derived value, is owned by `MapView` (its Escape ladder and the pane's Escape branch read it).
 */
function RegionLevel({ activeMapEvent, region }) {
  const row = region.row;
  const locations = buildRegionLocationRows({
    regionName: row.name,
    points: region.points,
    driveMap: region.driveMap,
    scoreIndex: region.scoreIndex,
    tideIndex: region.tideIndex,
    date: activeMapEvent.date,
    targetType: activeMapEvent.eventType,
    // Passed rather than defaulted: how many places the panel names is a fact about this surface,
    // and stating it here is what keeps the constant from being an export only its test reads.
    limit: REGION_PANEL_LOCATIONS,
  });
  const gloss = regionGlossEntry(region.glossIndex, activeMapEvent.date, activeMapEvent.eventType, row.name);
  const regionPicks = region.picks;
  return (
    <MapRegionPanel
      key={row.name}
      row={activeMapEvent}
      region={row}
      locations={locations}
      gloss={gloss}
      // A shaped body (S5a-2): this region's picks facts; null for everyone else.
      picks={regionPicks ? (regionPicks.get(row.name) ?? EMPTY_REGION_PICKS) : null}
      // The S4 status line and the region door in the no-picks block, the change button in the actions, and the
      // every-sub-region door under them for a region with picks (S5a-3): one door per panel.
      {...buildRegionPanelSlots(row, regionPicks, region.doorFacts)}
      onBack={() => { region.onSetReturnTo(row.name); region.onSetRegion(null); }}
      // ⚠️ Neither of these clears the LEVEL, and mutation testing is why. Both close the
      // drilldown, `panelRows` is `EMPTY_ROWS` the moment it is closed, and `openDrilldown`
      // is the only writer of `'window-panel'` — so a stale name is unreachable, and a
      // clear here is a write no test can distinguish. `jumpToRegion` closes it itself
      // (`setOpenMapMenu(null)`): a jump is a completed navigation, and a panel left over
      // the ground the reader just asked to see is the defect its own doc records.
      onClose={region.onClose}
      // ⚠️ The THIRD exit that unmounts its own trigger, and the batch that fixed the ✕
      // and the sheet handoff missed it: `jumpToRegion` ends with `setOpenMapMenu(null)`,
      // so the pressed button goes with the panel and focus falls to `<body>`. Same
      // survivor, same reason.
      onZoomToRegion={(name) => { region.winPillRef.current?.focus(); region.onJumpToRegion(name); }}
      // ⚠️ `inPlan: false` — the sheet opens OVER the map with the panel's own window
      // focused, the same peek route the callout's `Four days here ›` takes since O-18,
      // so the sheet's footer map door is stamped `inPlace` and cannot import the Plan's
      // lens onto the map this reader is already looking at. The region is added here
      // rather than carried on the row: the panel IS one region, so a row repeating it
      // would be a second place for the same string to be wrong.
      onOpenLocationSheet={(spot) => region.onOpenLocationSheet(
        false, { ...spot, regionName: row.name },
      )}
    />
  );
}

/** The drilldown's first level: the window's regions, ranked, with the note above them. */
function WindowLevel({ activeMapEvent, win }) {
  const verdict = win.verdicts.get(activeMapEvent.id) ?? null;
  const shapedSolar = win.regionPicks && activeMapEvent.kind === EVENT_KIND.SOLAR;
  const leadRegion = verdict?.regionName ?? null;
  const key = `${activeMapEvent.date}|${activeMapEvent.eventType}`;
  const note = shapedSolar
    // A shaped body (S5a-2): the lead-outside note, or none at all for a reader with no pick.
    ? shapedWindowPanelNote({ rows: win.rows, leadRegion })
    : windowPanelNote({
      verdict,
      isSolar: activeMapEvent.kind === EVENT_KIND.SOLAR,
      scopeIsArea: win.scopeIsArea,
      // A window the tier's answer names but with nothing in reach in the scope has no verdict: its own note.
      emptyScope: win.reachVerdictSource?.windowKeys.has(key)
        ? { tierMinutes: win.reachVerdictSource.tierMinutes } : null,
    });
  return (
    <MapWindowPanel
      row={activeMapEvent}
      verdict={verdict}
      note={note}
      rows={win.rows}
      noteStrong={shapedSolar ? shapedNoteLead({ rows: win.rows, leadRegion }) : null}
      scopeIsArea={win.scopeIsArea}
      onClose={win.onClose}
      // ⚠️ The row's NAME is stored, keyed to the window it was pressed on — never the
      // row object. The region panel re-finds it every render off `panelRows`, so its
      // header prints the figures this panel is printing right now rather than a snapshot
      // taken a press ago; see `panelRegion`'s own doc for the window half of the key.
      onSelectRegion={(row) => win.onSetRegion(row.name)}
      focusRegion={win.focusRegion}
    />
  );
}

/**
 * The map's drilldown panels (code-quality-plan.md §4.1, Phase 2f-4): the Best bet reason, then the window panel or,
 * one level down, one region's panel. Their open/close state, the Escape ladder and the two derived values the ladder
 * reads (`panelRows`, `panelRegionRow`) stay in `MapView`; this component only draws and forwards the same writes.
 *
 * <p>⚠️ The two levels are mutually exclusive — the design gives the second a BACK arrow,
 * not a second frame — so `region.row` gates one out rather than painting over the
 * other. One panel means one z-index and one `useOutsideDismiss` root, and it is what
 * keeps anyone from reaching for a `Modal` to stack them (O-20).
 *
 * <p>⚠️ `activeMapEvent` is a second term on BOTH, not decoration: with a panel open the
 * map can lose its EV row — the briefing poll withdraws an elapsed window, or a handoff
 * moves the date — and it goes null. `isSolar` then read false, so the window panel
 * printed the NIGHT note over a solar map and an empty line saying no region had a
 * "night" answer.
 */
function MapDrilldown({ activeMapEvent, windowPanelOpen, bestBet, region, window: win }) {
  const levelsOpen = windowPanelOpen && Boolean(activeMapEvent);
  return (
    <>
      {/* The Best bet reason (glance-to-map-plan.md G1): a frame-level sibling of the chrome, never inside the
          group (its height would re-place the labels). A warning opens in place under its row instead
          (map-warning-row-plan.md M2), so it has no panel here. */}
      {bestBet.shown && <MapBestBetPanel pick={bestBet.pick} onClose={bestBet.onClose} />}
      {levelsOpen && region.row && <RegionLevel activeMapEvent={activeMapEvent} region={region} />}
      {levelsOpen && !region.row && <WindowLevel activeMapEvent={activeMapEvent} win={win} />}
    </>
  );
}

const EVENT_ROW = PropTypes.shape({
  id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  kind: PropTypes.string,
  date: PropTypes.string,
  eventType: PropTypes.string,
});

const REGION_SHAPE = PropTypes.shape({
  row: PropTypes.shape({ name: PropTypes.string.isRequired }),
  points: PropTypes.array,
  driveMap: PropTypes.instanceOf(Map),
  scoreIndex: PropTypes.object,
  tideIndex: PropTypes.object,
  glossIndex: PropTypes.object,
  picks: PropTypes.instanceOf(Map),
  doorFacts: PropTypes.object,
  winPillRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  onSetRegion: PropTypes.func.isRequired,
  onSetReturnTo: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onJumpToRegion: PropTypes.func.isRequired,
  onOpenLocationSheet: PropTypes.func.isRequired,
});

const WINDOW_SHAPE = PropTypes.shape({
  rows: PropTypes.array.isRequired,
  verdicts: PropTypes.instanceOf(Map).isRequired,
  regionPicks: PropTypes.instanceOf(Map),
  scopeIsArea: PropTypes.bool.isRequired,
  reachVerdictSource: PropTypes.shape({
    windowKeys: PropTypes.instanceOf(Set).isRequired,
    tierMinutes: PropTypes.number,
  }),
  focusRegion: PropTypes.string,
  onClose: PropTypes.func.isRequired,
  onSetRegion: PropTypes.func.isRequired,
});

MapDrilldown.propTypes = {
  /** The map's current EV row; null once the window is withdrawn. */
  activeMapEvent: EVENT_ROW,
  windowPanelOpen: PropTypes.bool.isRequired,
  bestBet: PropTypes.shape({
    shown: PropTypes.bool.isRequired,
    pick: PropTypes.object,
    onClose: PropTypes.func.isRequired,
  }).isRequired,
  region: REGION_SHAPE.isRequired,
  window: WINDOW_SHAPE.isRequired,
};

RegionLevel.propTypes = {
  activeMapEvent: EVENT_ROW.isRequired,
  region: REGION_SHAPE.isRequired,
};

WindowLevel.propTypes = {
  activeMapEvent: EVENT_ROW.isRequired,
  win: WINDOW_SHAPE.isRequired,
};

export default MapDrilldown;
