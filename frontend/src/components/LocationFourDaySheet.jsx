import React, { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import Modal from './shared/Modal.jsx';
import { FavouriteUpsell, useFavouriteUpsell } from './shared/FavouriteToggle.jsx';
import LocationSheetRow from './LocationSheetRow.jsx';
import {
  HourlySection, SheetFooter, SheetHead, SheetNotes,
} from './LocationSheetSections.jsx';
import { WarningFooter } from './WarningChip.jsx';
import { useWarnings } from '../context/WarningsContext.jsx';
import { formatDriveDuration } from '../utils/briefingDisplay.js';
import { buildLocationSheet } from '../utils/locationSheet.js';
import {
  driveTextOf, headMetaOf, hideStateOf, horizonWordOf, modalLabelOf, placeSubRegionOf, rowWarningsOf, scanRowsOf,
  seedKeyOf, toggledKeys, withDefaults, withKeyOpen,
} from './locationFourDaySheetModel.js';

/**
 * Which rows are expanded, and the two ways a row opens — seeded from the first render that has something to seed
 * FROM.
 *
 * <p>The best window opens on arrival, which is the prototype's own behaviour and the reason this
 * sheet needs no separate lead paragraph: the design repeats the best window's prose above a
 * timeline whose best row is already showing it, and §6's density rule is what that duplication
 * looks like one screen down. Where there is no best — fewer than two rated windows — the first
 * rated row opens instead, so the sheet never arrives fully closed while it has something to say.
 *
 * <p>⚠️ <b>Not a bare {@code useState} initialiser, and an adversarial review is why.</b> The
 * ratings arrive over their own fetch, so a sheet opened from a search result that landed first
 * mounts with nothing rated, seeds an empty set, and then — when the scores arrive — shows a lead
 * line and a {@code ◎ best here} tag above rows that are all still closed. Seeding is therefore
 * deferred until there IS a seed, once, tracked by its own flag so that a reader who closes the
 * seeded row is never re-opened by a later poll.
 *
 * <p>The seed is adjusted DURING the render — React's own "adjusting state when a prop changes" pattern, the same one
 * `PlanSearch` uses for its cursor. In an effect there would be one commit showing the unseeded sheet.
 *
 * @param {{focusKey: ?string, bestKey: ?string, rows: object[]}} sheet the served sheet
 * @param {boolean} outsidePicks whether the place lies outside the reader's sub-regions
 * @param {boolean} scoresKnown whether the ratings response has arrived
 * @returns {{open: Set<string>, toggle: Function, focusRow: Function}}
 */
function useOpenRows(sheet, outsidePicks, scoresKnown) {
  const [open, setOpen] = useState(() => new Set());
  const [seeded, setSeeded] = useState(false);
  // ⚠️ The window the reader ARRIVED on comes FIRST (increment §1). Coming from the map callout's
  // clamped prose, the promise is "the rest of THIS narrative" — so the row carrying it must be the
  // one that opens, not this location's own best. Null from every other entry point, which leaves
  // the original best-then-first-rated seeding exactly as it was.
  // A place outside the reader's sub-regions has nothing rated, ever: the window they arrived on opens, else the
  // first row, and the first row only once the scores have loaded, so a slow load cannot seed a row the arrival
  // would have chosen otherwise (S5a-3).
  const seed = seedKeyOf(sheet, outsidePicks, scoresKnown);
  if (!seeded && seed) {
    setSeeded(true);
    setOpen(new Set([seed]));
  }
  const toggle = (key) => setOpen((current) => toggledKeys(current, key));
  /**
   * Opens and focuses a LATER row on THIS sheet — the tide-fit block's "next fit" affordance here
   * moves focus INSIDE the dialog rather than the map underneath it
   * (`plan-to-map-doors-plan.md` §5 #4's reasoning: a control inside an open sheet must not move
   * the surface it sits over). Every row's own toggle button is ALWAYS in the DOM regardless of
   * that row's expanded state — the accordion hides its BODY, never its header (the comment above
   * `.wf-loc-body` records why) — so the TARGET ELEMENT is reachable the instant this commits.
   * ⚠️ Its `aria-expanded` VALUE is not, though (adversarial review, accessibility lens): `setOpen`
   * is a request, not a commit, so a `.focus()` call in this same synchronous handler would land
   * before React flips the attribute to `"true"` — see the `requestAnimationFrame` below.
   */
  const focusRow = (key) => {
    setOpen((current) => withKeyOpen(current, key));
    // ⚠️ Deferred a frame (adversarial review, accessibility lens), the same defensive pattern
    // `shell/ShellLocationSheet.jsx`'s Plan-from focus move uses: `setOpen` above is a request, not a commit —
    // React flushes and re-renders AFTER this handler returns, so calling `.focus()` synchronously
    // here would land on `aria-expanded="false"` for one paint, a state/reality mismatch a screen
    // reader could announce as "collapsed" on a row that is in fact expanding. `requestAnimationFrame`
    // runs after that commit, so `aria-expanded` has already flipped to `"true"` by the time focus
    // lands and is announced.
    requestAnimationFrame(() => {
      document.querySelector(`[data-window="${key}"] [data-testid="location-sheet-row-toggle"]`)
        ?.focus();
    });
  };
  return { open, toggle, focusRow };
}

/**
 * Everything the sheet derives from its props before it draws: the served sheet, the open rows, the drive and the
 * header meta, the wildlife-hide states, the tide wording, the Met Office warnings per shown row and the row the map
 * footer opens. Nothing here is decided on the client that the server did not already serve.
 *
 * @param {object} p the props, defaults applied
 * @returns {object} the view the drawing components read
 */
function useSheetView(p) {
  const { spot, location, outsidePicks, scoresKnown } = p;
  const sheet = useMemo(
    () => buildLocationSheet(spot, p.windows, {
      scoreIndex: p.scoreIndex, slotIndex: p.slotIndex, scoresKnown, reachById: p.reachById,
      scopeRegionNames: p.scopeRegionNames, origin: p.origin, todayStr: p.todayStr, location,
      focusWindowKey: p.focusWindowKey, regionGlossIndex: p.regionGlossIndex,
    }),
    [spot, p.windows, p.scoreIndex, p.slotIndex, scoresKnown, p.reachById, p.scopeRegionNames, p.origin,
      p.todayStr, location, p.focusWindowKey, p.regionGlossIndex],
  );
  const { open, toggle, focusRow } = useOpenRows(sheet, outsidePicks, scoresKnown);
  // The sheet's OWN wording for its horizon ("The next 4 days here", `leadLine`'s own sentence) — a NUMERAL, not
  // `TideFitBlock`'s spelled-out "four days" default (kept as that component's default for the callout).
  const tide = {
    index: p.tideAlignmentIndex,
    scanRows: scanRowsOf(sheet.rows),
    want: location?.tideType ?? null,
    horizonWord: horizonWordOf(sheet.rows),
  };
  // "1h 20min to Glenridding" when the minutes are measured to a drive point (reach-scoped-card-plan R1c); the miles
  // the sheet never printed stay unprinted.
  const drive = formatDriveDuration(sheet.driveMinutes);
  // The sub-region beside the region for a place outside the picks (design screen 06); absent when none is served.
  const placeSubRegion = placeSubRegionOf(location, spot);
  const meta = headMetaOf(sheet, outsidePicks, placeSubRegion, driveTextOf(drive, sheet.driveTo), p.originLabel);
  // ⚠️ A pure wildlife hide REPLACES the window rows with its hourly comfort forecast rather than adding a section
  // under them: its six window rows would each read "Not scored yet" forever. What the hide HAS is the table, so the
  // table is the sheet. The head, the meta row and the footer are the place's own and stay. Every other location
  // takes the window rows exactly as before: `shownRows` is `sheet.rows` itself for them.
  const hide = hideStateOf(location, spot, sheet.rows);
  const shownRows = hide.hourlyBody ? [] : sheet.rows;
  // Met Office weather warnings, per window (weather-warnings-plan.md W2): never read by, or written to, a rating.
  const served = useWarnings();
  const rowWarnings = rowWarningsOf(served, shownRows, location, spot);
  return {
    sheet, open, toggle, focusRow, tide, drive, placeSubRegion, meta, hide, shownRows, served, rowWarnings,
    anyRowWarning: rowWarnings.some((list) => list.length > 0),
    handoff: sheet.rows.find((row) => row.key === sheet.handoffKey) ?? null,
    place: { spot, location },
    reader: { scoresLocked: p.scoresLocked, outsidePicks, isPro: p.isPro },
  };
}

/**
 * The one scroll container: the lead and notes, a hide's hourly table, and the window rows. One scroller, not four
 * pinned bands — the lead line is prose ABOUT the rows and rides with them, which is what keeps the card inside
 * `.wf-sheet-card`'s `max-height: calc(100dvh - 32px); overflow: hidden` at 400% zoom.
 *
 * <p>⚠️ For a hide the one scroller holds no focusable element (a table has none), so a keyboard reader — Safari in
 * particular, whose Tab skips scrollable containers that hold nothing focusable — could never reach the later days. It
 * is made a named, focusable region only then; a sky location's scroller holds its row buttons and needs nothing.
 * Dialog focus still lands on the dialog root (`useDialogFocus`), so this is reached by Tab after the Close button and
 * steals nothing.
 *
 * @param {object} props
 * @param {object} props.view `useSheetView`'s result
 * @param {?object} props.eclipseIndex `buildEclipseIndex`'s result
 * @param {string} props.todayStr today's UK date
 * @param {?Function} props.onOpenSubRegions opens Settings on the picker
 * @returns {React.ReactElement}
 */
function SheetScroller({
  view, eclipseIndex, todayStr, onOpenSubRegions,
}) {
  const { sheet, hide, place } = view;
  return (
    <div
      data-testid="location-sheet-rows"
      className="wf-loc-rows"
      {...(hide.hourlyBody ? {
        tabIndex: 0,
        role: 'region',
        'aria-label': `${sheet.name} hourly comfort forecast`,
      } : {})}
    >
      <SheetNotes
        sheet={sheet}
        reader={view.reader}
        hide={hide}
        placeSubRegion={view.placeSubRegion}
        onOpenSubRegions={onOpenSubRegions}
      />

      {hide.isHide && <HourlySection sheet={sheet} location={place.location} todayStr={todayStr} />}

      {view.shownRows.map((row, rowIndex) => (
        <LocationSheetRow
          key={row.key}
          row={row}
          rowIndex={rowIndex}
          expanded={view.open.has(row.key)}
          onToggle={view.toggle}
          onFocusRow={view.focusRow}
          bestKey={sheet.bestKey}
          place={place}
          tide={view.tide}
          eclipseIndex={eclipseIndex}
          reader={view.reader}
          drive={view.drive}
          warnings={view.rowWarnings[rowIndex]}
          warningsHref={view.served.metOfficeUrl}
        />
      ))}
    </div>
  );
}

SheetScroller.propTypes = {
  view: PropTypes.object.isRequired,
  eclipseIndex: PropTypes.object,
  todayStr: PropTypes.string,
  onOpenSubRegions: PropTypes.func,
};

/**
 * One place, its next solar windows, and what each one costs to reach (plan D10, P8).
 *
 * <h2>Ways in, and what it stacks over</h2>
 *
 * <p>P8 hung this off the search alone (§9.9, owner-resolved 2026-08-20); it now opens from a Find result on any
 * tab, from the Map callout's {@code Four days here ›} (over the Map, without moving the tab), from Ask's
 * {@code Open in Plan ›} and from a spot row on the area sheet, which it then stacks over. The window popup and the
 * pick dialog it once stacked over were deleted (glance-to-map-plan.md G2b), so the layer under it is the area sheet
 * or nothing.
 *
 * <p>Escape takes exactly one layer per press: an area sheet underneath declines the key while this one is up
 * ({@code stackedOverLayer} counts {@code sheetSpot}), so a press takes this sheet off and leaves the area sheet
 * behind it. It is wired exactly as {@code WindowSpotSheet}'s is, because they are the same rung.
 *
 * <p>⚠️ <b>{@code escapeEnabled}'s {@code searchSeed} arm is a belt that can no longer engage.</b> Every route into
 * search guards on {@code stackedOverLayer}, so the supported stack is two deep (plan-matrix §4 A22). Nor can search
 * survive the way in: {@code PlanSearch} calls {@code onClose} on every pick, so a search result closes it in the
 * same commit that opens this.
 *
 * <p>The map is not lost: the footer carries it, and names the window it will open in the
 * vocabulary the strip behind it uses.
 *
 * <h2>The one page-wide rule this surface can break, and how it does not</h2>
 *
 * <p>Search matches the <em>whole roster</em>, which is what makes this the first surface able to
 * render a drive to a place the current origin's scope does not contain — the condition
 * {@code leaveBy}'s Javadoc named in P7 as the one that would reopen the wrapped-{@code HH:mm}
 * ambiguity. It is reopened, and it is closed here rather than argued away: the departure line reads
 * {@code leaveByParts}, which returns the departure's own UK date, and the row names that day
 * whenever it is not the event's. Nothing is conditioned on a measured drive ceiling — that ceiling
 * has already moved twice.
 *
 * <h2>Confidence rides the existing channel and never touches the star</h2>
 *
 * <p>The design draws {@code ◐ 88%} on every row. D3 rejects the percentage outright — this
 * project's confidence is three-tier and a percentage would invent precision the backend never
 * claimed — so a row takes {@code ProvisionalMark} on the low tier, which is exactly what the shared
 * the since-deleted {@code VerdictPill} and the Best Bet pill already do. The fill decay that the grid cells carry has
 * no home here: the only coloured surface on a row is the rating badge, and CLAUDE.md is explicit
 * that the quality signal is never dimmed by the confidence channel. The mark is absent on an
 * unrated row, because the channel qualifies a forecast and there is none to qualify.
 *
 * <h2>⚠️ The "Plan from here" footer moves the origin only AFTER every surface has closed</h2>
 *
 * <p>P8 refused this action outright, and the refusal's reasoning is intact: moving the origin from
 * inside an open sheet swaps {@code effectiveReachById} and the scope underneath it, so the drive
 * figure, the base named beside it, the outside badge and <em>every departure time on every row</em>
 * would change while the reader is looking at them. D-4 resolves it by removing the condition rather
 * than the objection — {@code close-then-move}: this component calls {@code onClose} and only then
 * {@code onPlanFrom}, and the shell's handler takes every other layer down before it calls
 * {@code setOrigin}. The origin never moves under an open surface, which is what P8's invariant
 * actually says. The ordering is asserted as an ordering, not as an outcome, because a later edit
 * that merely reached the same end state would silently lose it.
 *
 * <p>Eligibility is <b>not</b> decided here. {@code planOrigin.originAction} owns the three
 * disqualifiers (switched off, no base town, already the origin) and the search dropdown asks it the
 * same question — one verdict, two surfaces, so a region the box calls unplannable can never be
 * offered by a dialog the box opened. Where it says no, the footer states the reason as a sentence
 * rather than rendering a dead control (plan §3 rule 14).
 *
 * @param {object}   props
 * @param {object}   props.spot        the heat spot the reader searched for
 * @param {Array}    props.windows     {@code buildHeatStripCards}' descriptors
 * @param {?object}  [props.scoreIndex] from {@code buildScoreIndex}
 * @param {?object}  [props.slotIndex]  from {@code buildSlotIndex}
 * @param {boolean}  [props.scoresKnown] whether the ratings response has arrived. Defaults FALSE, so
 *        a caller that has not thought about it makes no claim — the since-deleted {@code WindowRowFieldMap}'s rule
 * @param {?Map}     [props.reachById]  the reach map the PAGE plans from
 * @param {string[]} [props.scopeRegionNames] the region names in scope
 * @param {?object}  [props.origin]     the origin descriptor, for the outside badge's wording
 * @param {string}   [props.originLabel] the place the drive is measured from
 * @param {string}   [props.todayStr]   today's UK date
 * @param {Function} props.onClose     dismisses the sheet
 * @param {Function} [props.onShowOnMap] opens the map on (date, targetType, location name).
 *        Absent whenever the shell has no map door (doors D3, `plan-to-map-doors-plan.md` §3 D3
 *        task 2) — withheld rather than a no-op, so the footer renders {@code location-sheet-nomap}
 *        instead of a button that calls nothing
 * @param {?object}  [props.planFrom]   {@code {name, reason}} for this place's own region — the
 *        footer's origin action. Null where the place has no region, or none the shell holds a
 *        record for, in which case the action is absent entirely
 * @param {Function} [props.onPlanFrom] moves the origin to that region. Its ABSENCE is what turns
 *        the action into a stated reason instead of a control
 * @param {?object}  [props.location] this place's roster record, for the meta row the map's route
 *        needs this sheet to carry (increment §2) and the per-row tide sentence (§3). Optional:
 *        with no record the row is absent rather than blank
 * @param {?object}  [props.tideAlignmentIndex] `utils/locationSheet.buildTideAlignmentIndex`'s
 *        result — the tide-fit block on every solar row (T5, `docs/engineering/tide-window-plan.md`)
 *        reads THIS location's own entry per window for the block itself, and scans the whole index
 *        forward for the miss rows' "next fit" jump. Null renders no block at all — the same
 *        honest degrade a payload that predates the field gets
 * @param {?object}  [props.eclipseIndex] `utils/locationSheet.buildEclipseIndex`'s result (L4) —
 *        the per-location eclipse line (L7) on every solar row reads THIS location's own entry per
 *        window, exactly like {@code tideAlignmentIndex} above. Null renders no line at all, on a
 *        payload that predates the field or on any night with no catalogued eclipse
 * @param {?Function} [props.restoreFocusFallback] where focus goes on close when the element that was
 *        focused at opening cannot take it back — {@code Modal}'s own option. Ask PhotoCast's "Open in
 *        Plan ›" (F5) is the caller: pressed inside Ask's sheet, whose own close leaves the page with
 *        nowhere focused, so the opener this sheet captures is {@code <body>}. Omitted, the close is
 *        exactly what it was
 * @param {boolean} [props.isPro] true for PRO and ADMIN readers (a boolean, never the role) — read
 *        only by the C2 forecast-detail block's gating, which mirrors the overlay popup's
 * @param {boolean} [props.scoresLocked] true when the reader does not have the Red Sky / Golden Hour
 *        scores and the written why (a boolean, never the role; pro-features-gate-plan.md §5). The score
 *        data is already absent from the rows; this drops the "Nothing written about this one yet." line
 *        (it would tell a locked reader the forecast has no prose) and draws one upsell door on a sky sheet
 * @param {boolean} [props.outsidePicks] true when the server's served list leaves this place outside the reader's
 *        sub-regions (sub-regions-plan §11 S5a-3, decision 12; never the role). Its own state: the header badge says
 *        "Outside your sub-regions" (it wins over the scope badge), a block says why there are no ratings with the S4
 *        button and the place door, and every row's rating slot is EMPTY: no "Not scored yet", no `unratedWord`,
 *        no "best here", no lead line, no scores door, no "Nothing written". Light times, the region's gloss, the
 *        comfort rows and the tide stay. False draws exactly what the sheet always drew
 * @param {?Function} [props.onOpenSubRegions] opens Settings on the picker from the block's button; the shell
 *        closes this sheet (and any layer under it) first, so no third dialog stacks up
 */
export default function LocationFourDaySheet(props) {
  const p = withDefaults(props);
  const {
    spot, onClose, onShowOnMap, planFrom, onPlanFrom, escapeEnabled, restoreFocusFallback, outsidePicks,
    eclipseIndex, todayStr, onOpenSubRegions,
  } = p;
  const favouriteUpsell = useFavouriteUpsell();
  const view = useSheetView(p);
  const { sheet, served, place } = view;
  return (
    <Modal
      // Counted, never asserted: `heatStripCards` folds `upcomingEvents`, which shortens as the day
      // burns down and is uncapped on the degrade path — so "the next N windows" was a number the
      // payload does not guarantee, and it is this dialog's ENTIRE accessible name, invisible to a
      // sighted check. A four-window fixture was announcing six. A hide has no windows to count: it
      // names what it shows.
      label={modalLabelOf(view.hide.hourlyBody, sheet.name, sheet.rows.length)}
      onClose={onClose}
      bare
      // Nothing here is lost by dismissing: rows of forecast the page behind still holds.
      // ⚠️ Conditional since M2, and that IS the Escape order. `Modal` installs a document-level
      // Escape listener per instance, so two open dialogs both close on one press. Each layer
      // declines the key while something sits over it, which makes a press take exactly one layer
      // (plan-matrix §6 M2.5). Defaults to true, so a caller that does not stack is unchanged.
      closeOnEscape={escapeEnabled}
      /* ⚠️ ONE predicate, two consequences, and they must never come apart: the layer that
         answers Escape is the layer that is not `inert`. M5 measured the alternative in a browser —
         three `aria-modal` dialogs at once and a Tab out of the top one landing inside the dialog
         underneath — so a stacked layer holds no tab stops and leaves the accessibility tree, while
         the top one keeps both. Derived from `escapeEnabled` rather than taking a second prop
         precisely so a future caller cannot set one and forget the other. See `Modal`'s own note
         for what this is NOT: it is not a focus trap, and Tab still leaves the topmost dialog. */
      stacked={!escapeEnabled}
      restoreFocusFallback={restoreFocusFallback}
      data-testid="location-sheet"
    >
      <div className="wf-sheet-card">
        <SheetHead
          sheet={sheet}
          meta={view.meta}
          outsidePicks={outsidePicks}
          favouriteId={spot?.id ?? place.location?.id ?? null}
          favouriteUpsell={favouriteUpsell}
          onClose={onClose}
        />
        <FavouriteUpsell upsell={favouriteUpsell} />

        <SheetScroller
          view={view}
          eclipseIndex={eclipseIndex}
          todayStr={todayStr}
          onOpenSubRegions={onOpenSubRegions}
        />

        {served.enabled && (
          <WarningFooter
            showAttribution={view.anyRowWarning}
            stale={served.stale}
            lastCheckedAt={served.lastCheckedAt}
            attribution={served.attribution}
            href={served.metOfficeUrl}
            className="px-3 pt-2"
          />
        )}

        <SheetFooter
          name={sheet.name}
          planFrom={planFrom}
          onPlanFrom={onPlanFrom}
          onClose={onClose}
          handoff={view.handoff}
          onShowOnMap={onShowOnMap}
        />
      </div>
    </Modal>
  );
}

LocationFourDaySheet.propTypes = {
  /**
   * Whether Escape closes THIS dialog. False while another layer sits over it — the shell owns that
   * ordering, because only it knows what else is open (plan-matrix §6 M2.5).
   */
  escapeEnabled: PropTypes.bool,
  restoreFocusFallback: PropTypes.func,
  spot: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    name: PropTypes.string,
    regionName: PropTypes.string,
    /** Set by `buildHeatSpots`: false for a place that is not a sky subject (a hide, a wood) —
     * read only to avoid painting window rows for one before its roster record has joined. */
    skySubject: PropTypes.bool,
    /** The place's served sub-region, named in the outside-your-sub-regions block (S5a-3). */
    subRegionName: PropTypes.string,
  }).isRequired,
  windows: PropTypes.arrayOf(PropTypes.object),
  scoreIndex: PropTypes.object,
  slotIndex: PropTypes.object,
  scoresKnown: PropTypes.bool,
  reachById: PropTypes.instanceOf(Map),
  scopeRegionNames: PropTypes.arrayOf(PropTypes.string),
  origin: PropTypes.shape({ name: PropTypes.string }),
  originLabel: PropTypes.string,
  todayStr: PropTypes.string,
  onClose: PropTypes.func.isRequired,
  onShowOnMap: PropTypes.func,
  /**
   * This place's own region, as the footer's origin action. {@code reason} is read only when
   * {@code onPlanFrom} is absent — one of {@code originAction}'s three, verbatim.
   */
  planFrom: PropTypes.shape({
    name: PropTypes.string.isRequired,
    reason: PropTypes.string,
  }),
  onPlanFrom: PropTypes.func,
  /**
   * This place's roster record — {@code locationType}, {@code bortleClass}, {@code tideType} — for
   * the meta row and the per-row tide sentence (increment §2/§3). Optional and null-safe: a caller
   * that has no roster to hand simply gets no meta row, which is the honest degrade rather than a
   * row of blanks.
   */
  location: PropTypes.shape({
    locationType: PropTypes.oneOfType([PropTypes.string, PropTypes.arrayOf(PropTypes.string)]),
    bortleClass: PropTypes.number,
    tideType: PropTypes.arrayOf(PropTypes.string),
    /** The place's served sub-region (S5a-3). */
    subRegionName: PropTypes.string,
    /** The record's per-date forecasts — read only for a wildlife hide's hourly comfort rows. */
    forecastsByDate: PropTypes.instanceOf(Map),
  }),
  /**
   * {@code date:targetType} of the window the reader arrived on — the map callout's route only.
   * Opens that row and points the footer's map action back at it. Null everywhere else.
   */
  focusWindowKey: PropTypes.string,
  /** From {@code regionGloss.buildRegionGlossIndex} — this sheet's prose fallback. */
  regionGlossIndex: PropTypes.instanceOf(Map),
  /**
   * From {@code locationSheet.buildTideAlignmentIndex} — the tide-fit block on every solar row
   * (T5, `docs/engineering/tide-window-plan.md`).
   */
  tideAlignmentIndex: PropTypes.object,
  /**
   * From {@code locationSheet.buildEclipseIndex} (L4) — the eclipse spot line on every solar row
   * (L7, `docs/engineering/lunar-eclipse-plan.md`).
   */
  eclipseIndex: PropTypes.object,
  /**
   * True for PRO and ADMIN readers — a boolean, never the role (plan §5c). Read only by the C2
   * forecast-detail block, whose gating mirrors the overlay popup's: a LITE reader gets the plain
   * aerosol wording, no inversion badge and a locked bluebell badge. Defaults to the LITE reading.
   */
  isPro: PropTypes.bool,
  /**
   * True when the reader does not have the scores or the written why (a boolean, never the role). Drops the
   * "Nothing written about this one yet." branch only and draws one upsell door on a sky sheet.
   */
  scoresLocked: PropTypes.bool,
  /** The place lies outside the reader's sub-regions (S5a-3): its own state, with no rating slot at all. */
  outsidePicks: PropTypes.bool,
  /** Opens Settings on the sub-region picker; the shell closes this sheet first. */
  onOpenSubRegions: PropTypes.func,
};
