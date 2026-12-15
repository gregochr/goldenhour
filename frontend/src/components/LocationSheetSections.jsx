import React, { useMemo } from 'react';
import PropTypes from 'prop-types';
import ProUpsellDoor, {
  regionInSentence, SCORES_UPSELL_BODY, SCORES_UPSELL_HEADING, SCORES_UPSELL_LABEL,
} from './shared/ProUpsell.jsx';
import { SubRegionActionButton, SubRegionStatusLine } from './subregions/SubRegionActions.jsx';
import { PlaceDoor } from './subregions/SubRegionDoors.jsx';
import FavouriteToggle from './shared/FavouriteToggle.jsx';
import CloseButton from './shared/CloseButton.jsx';
import HourlyComfortTable from './HourlyComfortTable.jsx';
import { hourlyDaysOf } from '../utils/hourlyComfort.js';
import Facts from './shared/Facts.jsx';

/**
 * The sentence in the block above the rows of a place outside the reader's sub-regions (handoff task 5). With no
 * sub-region served the first clause names the place instead, and with no region the second says only the light.
 *
 * @param {{subRegionName: ?string, place: string, regionName: ?string}} facts
 * @returns {string}
 */
export function outsideText({ subRegionName, place, regionName }) {
  const why = subRegionName
    ? `${subRegionName} isn't one of your sub-regions, so ${place} has no ratings for you.`
    : `${place} isn't in one of your sub-regions, so it has no ratings for you.`;
  const still = regionName
    ? `Light times and the forecast for ${regionInSentence(regionName)} still show.`
    : 'Light times still show.';
  return `${why} ${still}`;
}

/**
 * The sheet's head: the place's name, its meta line, the one scope badge, the favourite toggle and the close button.
 *
 * @param {object} props
 * @param {{name: string, outsideScope: boolean, outsideLabel: ?string}} props.sheet the served sheet
 * @param {string[]} props.meta the meta line's parts
 * @param {boolean} props.outsidePicks whether the place lies outside the reader's sub-regions
 * @param {?(number|string)} props.favouriteId the place's id for the favourite toggle
 * @param {object} props.favouriteUpsell `useFavouriteUpsell()`'s value
 * @param {Function} props.onClose dismisses the sheet
 * @returns {React.ReactElement}
 */
export function SheetHead({
  sheet, meta, outsidePicks, favouriteId, favouriteUpsell, onClose,
}) {
  return (
    <div className="wf-sheet-head">
      <span data-testid="location-sheet-title" className="wf-sheet-t">{sheet.name}</span>
      {meta.length > 0 && (
        <span data-testid="location-sheet-meta" className="wf-sheet-w tabular-nums">
          <Facts items={meta} />
        </span>
      )}
      {/* ⚠️ It NAMES the scope. The prototype's bare "outside your plan" means two different
          things — outside the home planning area, or not in the origin's region — and only one
          of them is about distance, so a Dales spot 45 minutes from a Keswick base wore the
          badge directly above "45 min from Keswick" and read as a broken filter. */}
      {outsidePicks ? (
        // Outside the reader's sub-regions wins over the scope badge: one badge, the grey family (S5a-3).
        <span data-testid="location-sheet-outside" data-scope="picks" className="wf-loc-out tabular-nums">
          Outside your sub-regions
        </span>
      ) : sheet.outsideScope && (
        <span data-testid="location-sheet-outside" className="wf-loc-out tabular-nums">
          {sheet.outsideLabel}
        </span>
      )}
      {/* Your places (F4): Bookmark / Bookmarked words, no aria-pressed; a Lite reader gets the Pro door below the head. */}
      <FavouriteToggle
        kind="place"
        id={favouriteId}
        name={sheet.name}
        upsell={favouriteUpsell}
        testId="location-sheet-favourite"
      />
      <CloseButton label={`Close ${sheet.name}`} testId="location-sheet-close" onClick={onClose} />
    </div>
  );
}

SheetHead.propTypes = {
  sheet: PropTypes.shape({
    name: PropTypes.string,
    outsideScope: PropTypes.bool,
    outsideLabel: PropTypes.string,
  }).isRequired,
  meta: PropTypes.arrayOf(PropTypes.string).isRequired,
  outsidePicks: PropTypes.bool,
  favouriteId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  favouriteUpsell: PropTypes.object.isRequired,
  onClose: PropTypes.func.isRequired,
};

/**
 * The block above the rows of a place outside the reader's sub-regions: why there are no ratings, the status line, the
 * picker button and the place door. A wildlife hide is never rated, so "has no ratings for you" would be a claim about
 * nothing: it keeps the status line, the button and the door, and drops only the sentence.
 *
 * @param {object} props
 * @param {{name: string, regionName: ?string}} props.sheet the served sheet
 * @param {?string} props.placeSubRegion the place's own sub-region
 * @param {boolean} props.hourlyBody whether the sheet is a wildlife hide's hourly table
 * @param {?Function} props.onOpenSubRegions opens Settings on the picker
 * @returns {React.ReactElement}
 */
function OutsideBlock({
  sheet, placeSubRegion, hourlyBody, onOpenSubRegions,
}) {
  return (
    <div className="wf-loc-outside" data-testid="location-sheet-outside-block">
      {!hourlyBody && (
        <p className="wf-loc-outside-text" data-testid="location-sheet-outside-text">
          {outsideText({
            subRegionName: placeSubRegion,
            place: sheet.name,
            regionName: sheet.regionName,
          })}
        </p>
      )}
      <SubRegionStatusLine className="wf-loc-outside-line" testId="location-sheet-outside-status" />
      <div className="wf-loc-outside-actions">
        <SubRegionActionButton
          className="wf-btn wf-btn--secondary"
          testId="location-sheet-subregion-action"
          onOpen={onOpenSubRegions}
        />
        <PlaceDoor place={sheet.name} />
      </div>
    </div>
  );
}

OutsideBlock.propTypes = {
  sheet: PropTypes.shape({ name: PropTypes.string, regionName: PropTypes.string }).isRequired,
  placeSubRegion: PropTypes.string,
  hourlyBody: PropTypes.bool,
  onOpenSubRegions: PropTypes.func,
};

/**
 * Everything the scroller holds above the rows: the facts row, the outside-your-sub-regions block, the scores door, the
 * lead line, and the two "nothing to show yet" notes. Each is absent, never blank, in the states that cannot carry it.
 *
 * @param {object} props
 * @param {{name: string, meta: Array<{key: string, text: string}>, lead: ?string, rows: object[], regionName: ?string}}
 *        props.sheet the served sheet
 * @param {{outsidePicks: boolean, scoresLocked: boolean}} props.reader the reader's states
 * @param {{hourlyBody: boolean, hidePending: boolean}} props.hide the wildlife-hide states
 * @param {?string} props.placeSubRegion the place's own sub-region
 * @param {?Function} props.onOpenSubRegions opens Settings on the picker
 * @returns {React.ReactElement}
 */
export function SheetNotes({
  sheet, reader, hide, placeSubRegion, onOpenSubRegions,
}) {
  const { outsidePicks, scoresLocked } = reader;
  const { hourlyBody, hidePending } = hide;
  return (
    <>
      {/* The v3 lead block: the design's gold wash and its kicker treatment, carrying the
          SAME sentence P8 built. Omitted rather than zeroed when the ratings are unknown —
          `leadLine` carries why — and it states no denominator, which is the P8 lesson the plan
          restates for this phase (`2 windows at 4★+` / `none at 4★+`, never `1 OF 6`).

          ⚠️ The bundle's second line — the best window's prose, repeated above the timeline —
          is deliberately NOT built, and P8's own note is the reason: the best row arrives
          expanded, so that paragraph would be the same sentence twice, 200px apart, on a card
          whose whole complaint about the old design was quality-said-four-times. Uppercasing is
          a `text-transform`, so the DOM text and the accessible reading stay sentence case. */}
      {/* Increment §2's one addition: the facts that used to live ONLY on the map callout, so
          the callout is a strict subset of this sheet and clicking through never shows less.

          ⚠️ INSIDE the scroll container, not a fourth pinned band — two review lenses caught
          the first cut, which put it between the head and `.wf-loc-rows`. `.wf-sheet-card` is
          `max-height: calc(100dvh - 32px); overflow: hidden` with exactly one shrinkable child,
          and this row wraps (so its min-content height grows with the number of facts). The
          comment below records the identical defect from the lead line's own first cut: at
          320x256 (400% zoom) head + band + footer exceeded the budget and the footer's map
          action clipped with nothing able to scroll. It scrolls with the rows instead, which
          costs it nothing — it is a property of the place, read once.

          Absent, never blank, when no roster record was joined — the roster and the briefing
          arrive over two fetches, so a sheet can legitimately open before the record does. */}
      {sheet.meta.length > 0 && (
        <div data-testid="location-sheet-meta-row" className="wf-loc-smeta tabular-nums">
          {sheet.meta.map((m) => <span key={m.key}>{m.text}</span>)}
        </div>
      )}

      {outsidePicks && (
        <OutsideBlock
          sheet={sheet}
          placeSubRegion={placeSubRegion}
          hourlyBody={hourlyBody}
          onOpenSubRegions={onOpenSubRegions}
        />
      )}

      {scoresLocked && !outsidePicks && !hourlyBody && sheet.rows.length > 0 && (
        <div data-testid="location-sheet-scores-door" className="wf-loc-note">
          <ProUpsellDoor
            label={SCORES_UPSELL_LABEL}
            heading={SCORES_UPSELL_HEADING}
            body={SCORES_UPSELL_BODY}
            testIdPrefix="wf-scores-upsell"
            guide={{ section: 'fiery' }}
          />
        </div>
      )}

      {sheet.lead && !hourlyBody && !outsidePicks && (
        <p data-testid="location-sheet-lead" className="wf-loc-lead tabular-nums">{sheet.lead}</p>
      )}

      {sheet.rows.length === 0 && !hourlyBody && (
        // Reachable: the roster and the briefing arrive over two independent fetches, and search
        // reads the roster — so a sheet can be opened before there are any windows to show. It
        // says so rather than rendering a title over an empty card with no footer.
        // ⚠️ `.wf-loc-note`, NOT `.wf-loc-lead`, and the split arrived with M4's restyle. The
        // lead class is now a gold-washed kicker; sharing it dressed "nothing has
        // loaded" as the design's headline — emphasis on the one line that is an admission.
        <p data-testid="location-sheet-empty" className="wf-loc-note tabular-nums">
          No forecast loaded yet.
        </p>
      )}

      {hidePending && (
        <p data-testid="location-sheet-hide-pending" className="wf-loc-note tabular-nums">
          Loading this place…
        </p>
      )}
    </>
  );
}

SheetNotes.propTypes = {
  sheet: PropTypes.shape({
    name: PropTypes.string,
    meta: PropTypes.array,
    lead: PropTypes.string,
    rows: PropTypes.array,
    regionName: PropTypes.string,
  }).isRequired,
  reader: PropTypes.shape({ outsidePicks: PropTypes.bool, scoresLocked: PropTypes.bool }).isRequired,
  hide: PropTypes.shape({ hourlyBody: PropTypes.bool, hidePending: PropTypes.bool }).isRequired,
  placeSubRegion: PropTypes.string,
  onOpenSubRegions: PropTypes.func,
};

/**
 * A wildlife hide's hourly comfort forecast, by day, in UK time: it REPLACES the window rows. The days listed are every
 * day that has rows, plus the days the sheet's own windows span, so a day the forecast covers but the hourly job has
 * not written yet says so instead of not existing.
 *
 * @param {object} props
 * @param {{name: string, rows: Array<{date: string}>}} props.sheet the served sheet
 * @param {?object} props.location the roster record
 * @param {string} props.todayStr today's UK date
 * @returns {React.ReactElement}
 */
export function HourlySection({ sheet, location, todayStr }) {
  const hourlyDays = useMemo(
    () => hourlyDaysOf(location?.forecastsByDate, {
      fromDate: todayStr, alsoDates: sheet.rows.map((row) => row.date),
    }),
    [location, todayStr, sheet.rows],
  );
  return (
    <section data-testid="location-sheet-hourly" className="wf-loc-hourly">
      <p data-testid="location-sheet-hide-note" className="wf-loc-note tabular-nums">
        Wildlife hide: never scored for sky colour. Its hourly comfort forecast, by day, in UK time.
      </p>
      {hourlyDays.length === 0 && (
        <p data-testid="location-sheet-hourly-none" className="wf-loc-note tabular-nums">
          No hourly forecast yet.
        </p>
      )}
      {hourlyDays.map((day) => (
        <div key={day.date} data-testid="location-sheet-hourly-day" data-date={day.date}>
          <h3 className="wf-loc-hourly-day tabular-nums">{day.label}</h3>
          {day.rows.length > 0 ? (
            <HourlyComfortTable
              rows={day.rows}
              label={`Hourly comfort at ${sheet.name}, ${day.label}`}
              headersVisible
              testId="location-sheet-hourly-table"
            />
          ) : (
            <p data-testid="location-sheet-hourly-day-none" className="wf-loc-note tabular-nums">
              No hourly forecast for this day yet.
            </p>
          )}
        </div>
      ))}
    </section>
  );
}

HourlySection.propTypes = {
  sheet: PropTypes.shape({ name: PropTypes.string, rows: PropTypes.array }).isRequired,
  location: PropTypes.object,
  todayStr: PropTypes.string,
};

/**
 * The sheet's footer: the "Plan from here" action (or the stated reason it is absent) and the show-on-map button (or
 * the note that the map opens once the forecast loads).
 *
 * <p>⚠️ CLOSE-THEN-MOVE, and the two calls are in this order deliberately (D-4, M4.3). The sheet takes ITSELF down
 * before it asks the page to re-frame, because the only surface this component can guarantee is its own; the shell's
 * handler takes every other layer down before it reaches `setOrigin`.
 *
 * @param {object} props
 * @param {string} props.name the place's name
 * @param {?{name: string, reason: ?string}} props.planFrom this place's own region as an origin, or null
 * @param {?Function} props.onPlanFrom moves the origin to that region
 * @param {Function} props.onClose dismisses the sheet
 * @param {?{date: string, targetType: string, label: string}} props.handoff the row the map opens on
 * @param {?Function} props.onShowOnMap opens the map on (date, targetType, location name)
 * @returns {React.ReactElement}
 */
export function SheetFooter({
  name, planFrom, onPlanFrom, onClose, handoff, onShowOnMap,
}) {
  return (
    <div className="wf-sheet-foot tabular-nums">
      {/* ⚠️ CLOSE-THEN-MOVE, and the two calls are in this order deliberately (D-4, M4.3). The
          sheet takes ITSELF down before it asks the page to re-frame, because the only surface
          this component can guarantee is its own; the shell's handler takes every other layer
          down before it reaches `setOrigin`. P8's invariant — the origin never moves under an
          open surface — is what both halves are protecting, and the class comment records why
          it was worth honouring rather than arguing away.

          The action is absent, not disabled, where the region cannot be an origin: a dead
          control is plan §3 rule 14's ban. `planOrigin.originAction` decides which, so this
          dialog and the search box that opened it cannot disagree about one region. */}
      {planFrom && (onPlanFrom ? (
        <button
          type="button"
          data-testid="location-sheet-plan"
          className="wf-loc-map"
          onClick={() => { onClose(); onPlanFrom(); }}
        >
          {/* Glyphs out of the accessible name — the same call `◎ best here` makes one band up,
              and for its reason: VoiceOver says "bullseye" in the middle of the control's name
              otherwise. What is left ("Plan from Northumberland") still contains every visible
              WORD in order, which is what 2.5.3 asks. */}
          <span aria-hidden="true">◎ </span>
          {`Plan from ${planFrom.name}`}
          <span aria-hidden="true"> ›</span>
        </button>
      ) : (
        <span data-testid="location-sheet-plan-note">{planFrom.reason}</span>
      ))}
      {/* Never withheld while there is a window to open AND a door to open it through — "the
          map is one tap further, never lost". It names the window in the STRIP's own
          vocabulary (`card.label` is `[kicker, when]`, so "Tonight Sunset" rather than a bare
          weekday), because a sheet showing several of them cannot leave the reader to guess
          which one a single button means, and a second vocabulary for the same window would
          make them translate.

          ⚠️ `onShowOnMap` is the SECOND clause, not folded into `handoff` — the shell withholds
          the prop entirely when it has no map door (doors D3, plan §3 D3 task 2), and a button
          gated on `handoff` alone would render with an `onClick` that calls nothing: the same
          dead-control shape `onPlanFrom` above is written to avoid. Both clauses false or true
          together in practice today (there is always a window once the sheet has rows), but the
          rule this button honours is "a door exists", not "a window exists" — the note below is
          the answer to EITHER being absent, not a special case for one of them. */}
      {(handoff && onShowOnMap) ? (
        <button
          type="button"
          data-testid="location-sheet-map"
          className="wf-loc-map"
          onClick={() => onShowOnMap(handoff.date, handoff.targetType, name)}
        >
          {/* ⚠️ ONE text node for the words, with the trailing `›` hidden AFTER it. An earlier shape hid a
              separator BETWEEN two phrases, which split the label into two ADJACENT text runs with only a
              hidden element between them; those glue under Playwright's accessible-name algorithm over
              Chromium's, WebKit's and Firefox's layout ("Show on mapTomorrow Sunrise", 2.5.3). The go mark
              now trails the whole label, so nothing is left to glue. */}
          {`Show on map: ${handoff.label}`}
          <span aria-hidden="true"> ›</span>
        </button>
      ) : (
        <span data-testid="location-sheet-nomap">The map opens once the forecast loads.</span>
      )}
    </div>
  );
}

SheetFooter.propTypes = {
  name: PropTypes.string,
  planFrom: PropTypes.shape({ name: PropTypes.string, reason: PropTypes.string }),
  onPlanFrom: PropTypes.func,
  onClose: PropTypes.func.isRequired,
  handoff: PropTypes.shape({
    date: PropTypes.string, targetType: PropTypes.string, label: PropTypes.string,
  }),
  onShowOnMap: PropTypes.func,
};
