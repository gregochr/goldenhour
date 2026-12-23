import React from 'react';
import PropTypes from 'prop-types';
import ProvisionalMark from './shared/ProvisionalMark.jsx';
import ScoreBar from './ScoreBar.jsx';
import TideFitBlock from './map/TideFitBlock.jsx';
import EclipseSpotLine from './map/EclipseSpotLine.jsx';
import LocationSheetFacts from './map/LocationSheetFacts.jsx';
import { WarningChips } from './WarningChip.jsx';
import Chevron from './shared/Chevron.jsx';
import SkySymbol from './shared/SkySymbol.jsx';
import { confidenceTreatment } from '../utils/confidenceUtils.js';
import { spotBadgeStyle } from '../utils/windowFirstSpots.js';
import { rampFor } from '../utils/scoreRamp.js';
import { useTheme } from '../hooks/useTheme.js';
import { SKY_LABEL } from '../utils/skyCondition.js';
import { regionKicker } from '../utils/regionKicker.js';
import Facts from './shared/Facts.jsx';
import {
  dimOf, noWhyTextOf, rowFactsOf, showsNoWhy, stateTextOf,
} from './locationFourDaySheetModel.js';

/**
 * The rating slot of a row's title line: the star badge when the row is rated, else its state words (an away day, a
 * forecast window with no rating, or "Loading ratings…"), else nothing for a forecast window of a place outside the
 * reader's sub-regions.
 *
 * @param {object} props
 * @param {object} props.row the sheet row
 * @param {boolean} props.outsidePicks whether the place lies outside the reader's sub-regions
 * @returns {?React.ReactElement}
 */
function RatingSlot({ row, outsidePicks }) {
  // The theme's ramp (F4a): a theme change re-renders this and re-colours the badge.
  const ramp = rampFor(useTheme());
  const badge = spotBadgeStyle(row.rating, ramp);
  if (badge) {
    return (
      <span
        data-testid="location-sheet-rating"
        className="wf-loc-st tabular-nums"
        style={badge}
      >
        {/* NVDA at its default symbol level does not speak U+2605, so the row's
            most decision-relevant datum would be announced as a bare integer
            beside a clock time. The same reason applies to every star on this surface. */}
        <span aria-hidden="true">{`${row.rating}★`}</span>
        <span className="sr-only">{`${row.rating} stars`}</span>
      </span>
    );
  }
  if (outsidePicks && !row.away) return null;
  // Three states, three sentences. An away day says nobody forecast it; a
  // forecast window with no rating says what the SLOT's own served verdict
  // says (`row.unratedWord`: "Not rated" when the weather passed it and no
  // rating called it, "Stood down" for a weather stand-down, "Not scored yet" when
  // nothing was served — unrated-verdict-plan.md U2, Codex review of #1140:
  // it used to be this one hardcoded phrase for all three); and while the
  // ratings request is in flight or failed the sheet says nothing about the
  // pipeline at all, because that would be a claim about the forecast built
  // out of our own fetch (`scoresLoaded`'s own rule).
  return (
    <span data-testid="location-sheet-state" className="wf-loc-none tabular-nums">
      {stateTextOf(row)}
    </span>
  );
}

RatingSlot.propTypes = {
  row: PropTypes.object.isRequired,
  outsidePicks: PropTypes.bool,
};

/**
 * The first line of a row's toggle: the screen-reader words, the sky symbol, the event word and time, the "best here"
 * tag, the rating slot and the provisional mark.
 *
 * @param {object} props
 * @param {object} props.row the sheet row
 * @param {?string} props.bestKey `sheet.bestKey`
 * @param {boolean} props.outsidePicks whether the place lies outside the reader's sub-regions
 * @returns {React.ReactElement}
 */
function RowTitle({ row, bestKey, outsidePicks }) {
  const treatment = confidenceTreatment(row.confidence);
  return (
    <span className="wf-loc-ttl">
      {/* The date box is decorative to a screen reader, so BOTH its words are spoken
          here instead — the weekday, because a control named "Sunrise 05:12" six
          times over is six identical names for six different days, and the
          day-of-month, because it is visible label text and 2.5.3 requires the
          accessible name to contain it (speech input has nothing to match
          otherwise). */}
      <span className="sr-only">{`${row.dow} ${row.dayNum} `}</span>
      {/* The sky symbol (sky-symbols-plan.md, SK2): a picture, so aria-hidden, with its word said
          in `sr-only` beside it, the glyph convention this row's stars keep. */}
      {row.sky && SKY_LABEL[row.sky] && (
        <>
          <SkySymbol sky={row.sky} size={18} className="wf-loc-sky" />
          <span data-testid="location-sheet-sky-word" className="sr-only">{`${SKY_LABEL[row.sky]} `}</span>
        </>
      )}
      <span className="wf-loc-w">{row.eventWord}</span>
      {row.time && <span className="wf-loc-t tabular-nums">{row.time}</span>}
      {/* Scoped in words, because "best" unqualified reads as the forecast's own
          Best pick — a different, server-owned claim about the whole roster
          (`pickKind` on the matrix card). This one is a max over one location's own
          windows, and only exists when more than one of them was rated. The glyph
          is hidden: this arm wraps every decorative `◎`, and VoiceOver says
          "bullseye" in the middle of the row's name otherwise. */}
      {row.key === bestKey && !outsidePicks && (
        <span data-testid="location-sheet-best" className="wf-loc-tag tabular-nums">
          <span aria-hidden="true">◎ </span>
          Best here
        </span>
      )}
      <RatingSlot row={row} outsidePicks={outsidePicks} />
      {treatment.provisional && <ProvisionalMark title={treatment.label} />}
    </span>
  );
}

RowTitle.propTypes = {
  row: PropTypes.object.isRequired,
  bestKey: PropTypes.string,
  outsidePicks: PropTypes.bool,
};

/**
 * The departure line of a row's toggle: "↰ leave", the day marker when the departure is not on the event's own day,
 * the time and the drive.
 *
 * @param {object} props
 * @param {{dayWord: ?string, time: string}} props.leave `row.leave`
 * @param {?string} props.drive the formatted drive duration
 * @returns {React.ReactElement}
 */
function RowLeave({ leave, drive }) {
  return (
    <span data-testid="location-sheet-leave" className="wf-loc-lv tabular-nums">
      <Facts
        items={[
          (
            <>
              <span aria-hidden="true">↰</span>
              {' leave '}
              {/* ⚠️ The day marker, and the whole reason this sheet reads `leaveByParts`
                  rather than `leaveBy`. A spot card may print a bare `HH:mm` because every
                  drive it is handed sits inside a measured ceiling; search reaches the
                  whole roster, so this one does not — a 3h45 drive to an 04:40 sunrise
                  leaves at 00:35 on the reader's clock, the evening before. Derived from
                  the departure's OWN UK date rather than from a "does the drive exceed N
                  hours" test: the arithmetic already knows, and a threshold would have to
                  be re-measured every time the origin rules move. It sits BEFORE the clock
                  time, where it reads as one phrase — a trailing "Thu" beside a row whose
                  date box says Fri is two days in one line with nothing saying which owns
                  which. */}
              {leave.dayWord && (
                <b data-testid="location-sheet-leave-day">{`${leave.dayWord} `}</b>
              )}
              <b>{leave.time}</b>
            </>
          ),
          drive,
        ]}
      />
    </span>
  );
}

RowLeave.propTypes = {
  leave: PropTypes.shape({ dayWord: PropTypes.string, time: PropTypes.string }).isRequired,
  drive: PropTypes.string,
};

/**
 * A row's disclosure button: the date box, the title line, the departure line and the chevron.
 *
 * @param {object} props
 * @param {object} props.row the sheet row
 * @param {boolean} props.expanded whether the row's body is open
 * @param {string} props.bodyId the id of the body this button controls
 * @param {Function} props.onToggle flips a row, called with the row's key
 * @param {?string} props.bestKey `sheet.bestKey`
 * @param {boolean} props.outsidePicks whether the place lies outside the reader's sub-regions
 * @param {?string} props.drive the formatted drive duration
 * @returns {React.ReactElement}
 */
function RowToggle({
  row, expanded, bodyId, onToggle, bestKey, outsidePicks, drive,
}) {
  return (
    <button
      type="button"
      data-testid="location-sheet-row-toggle"
      className="wf-loc-head"
      aria-expanded={expanded}
      aria-controls={bodyId}
      onClick={() => onToggle(row.key)}
    >
      <span className="wf-loc-day tabular-nums" aria-hidden="true">
        <span className="wf-loc-dow">{row.dow}</span>
        <span className="wf-loc-dn">{row.dayNum}</span>
      </span>
      <span className="wf-loc-mid">
        <RowTitle row={row} bestKey={bestKey} outsidePicks={outsidePicks} />
        {row.leave && <RowLeave leave={row.leave} drive={drive} />}
      </span>
      <Chevron open={expanded} className="wf-loc-car" />
    </button>
  );
}

RowToggle.propTypes = {
  row: PropTypes.object.isRequired,
  expanded: PropTypes.bool.isRequired,
  bodyId: PropTypes.string.isRequired,
  onToggle: PropTypes.func.isRequired,
  bestKey: PropTypes.string,
  outsidePicks: PropTypes.bool,
  drive: PropTypes.string,
};

/**
 * The score bars of a row's body: only when at least one score is non-null, never an empty track.
 *
 * @param {object} props
 * @param {?number} props.fierySky the Red Sky score
 * @param {?number} props.goldenHour the Golden Hour score
 * @returns {?React.ReactElement}
 */
function RowScores({ fierySky, goldenHour }) {
  if (fierySky == null && goldenHour == null) return null;
  return (
    <div data-testid="location-sheet-scores" className="wf-loc-scores">
      {fierySky != null && (
        <ScoreBar
          label="Red Sky"
          score={fierySky}
          metric="fiery"
          testId="location-sheet-fiery"
          dense
          labelClassName="wf-loc-score-label"
        />
      )}
      {goldenHour != null && (
        <ScoreBar
          label="Golden Hour"
          score={goldenHour}
          metric="golden"
          testId="location-sheet-golden"
          dense
          labelClassName="wf-loc-score-label"
        />
      )}
    </div>
  );
}

RowScores.propTypes = {
  fierySky: PropTypes.number,
  goldenHour: PropTypes.number,
};

/**
 * The written why of a row, or the sentence saying there is none: prose naming its owner when it is
 * borrowed from the region, else (unless the reader's state forbids the sentence) "Nothing written" or its siblings.
 *
 * @param {object} props
 * @param {object} props.row the sheet row
 * @param {boolean} props.scoresLocked whether the reader does not have the scores or the written why
 * @param {boolean} props.outsidePicks whether the place lies outside the reader's sub-regions
 * @returns {?React.ReactElement}
 */
function RowWhy({ row, scoresLocked, outsidePicks }) {
  if (row.summary) {
    // Generated prose is set in the sans at the row size, in the secondary ink, like the
    // drill-down gloss, the map overlay's summary and the peek's clause.
    return (
      <p data-testid="location-sheet-why" className="wf-loc-why">
        {/* Borrowed prose names its owner. A region's gloss printed bare under a
            location's name reads as a read of THIS place — which, on an unscored
            window, is a claim nothing made. */}
        {row.summaryRegion && (
          <span data-testid="location-sheet-why-region" className="wf-loc-why-region">
            {regionKicker(row.summaryRegion)}
          </span>
        )}
        {row.summary}
      </p>
    );
  }
  if (!showsNoWhy(row, scoresLocked, outsidePicks)) return null;
  return (
    <p data-testid="location-sheet-nowhy" className="wf-loc-why muted tabular-nums">
      {/* ⚠️ No "you". A travel day is the OPERATOR'S, not the reader's — the arm is
          scrupulously impersonal about it everywhere else (the away cell says
          "away — n windows not forecast", `windowFirstStrip` exports
          `AWAY_STATE_LABEL`), and a pilot reader sitting at home on that Sunday
          would conclude the app holds a travel calendar of theirs. */}
      {noWhyTextOf(row)}
    </p>
  );
}

RowWhy.propTypes = {
  row: PropTypes.object.isRequired,
  scoresLocked: PropTypes.bool,
  outsidePicks: PropTypes.bool,
};

/**
 * The light line of a row's body: golden and blue hour for this window in the order they happen, each range
 * unbreakable. Absent when the row carries no light.
 *
 * @param {object} props
 * @param {?Array<{label: string, range: string}>} props.light `row.light`
 * @returns {?React.ReactElement}
 */
function RowLight({ light }) {
  if (!light) return null;
  // ⚠️ `whitespace-nowrap` PER WINDOW, and it is not cosmetic. The en dash is
  // UAX-14 class BA — break-AFTER — so once the line no longer fits, the greedy
  // break lands INSIDE a range: at 320px, a width this sheet's own media queries
  // design against, the run wraps to `… blue 20:41–` / `21:26`. That is exactly
  // the "golden 19:57–" half-window `lightWindow` refuses to produce, delivered
  // by layout instead of by data. The windows are separate `Facts` items between the
  // spans, and `Facts` puts the gap (and a hidden ", " for the accessible name) between them.
  return (
    <p data-testid="location-sheet-light" className="wf-loc-light tabular-nums">
      <Facts
        items={light.map((w) => (
          <span key={w.label} className="whitespace-nowrap">{`${w.label} ${w.range}`}</span>
        ))}
      />
    </p>
  );
}

RowLight.propTypes = {
  light: PropTypes.arrayOf(PropTypes.shape({ label: PropTypes.string, range: PropTypes.string })),
};

/**
 * A row's body: the score bars, the light line, the tide-fit block, the eclipse line, the why, and (while the row is
 * open) the forecast detail. Always mounted, hidden by attribute: an accordion that unmounts its body makes
 * `aria-controls` point at nothing for every closed row, which is what the attribute exists to avoid.
 *
 * @param {object} props
 * @param {object} props.row the sheet row
 * @param {string} props.bodyId the element id the toggle controls
 * @param {boolean} props.expanded whether the row is open
 * @param {object} props.facts `rowFactsOf`'s result for this row
 * @param {{want: ?(string[]), horizonWord: string}} props.tide the tide wording the block needs
 * @param {{scoresLocked: boolean, outsidePicks: boolean, isPro: boolean}} props.reader the reader's states
 * @param {Function} props.onFocusRow opens and focuses a later row of this sheet, called with the row's key
 * @returns {React.ReactElement}
 */
function RowBody({
  row, bodyId, expanded, facts, tide, reader, onFocusRow,
}) {
  return (
    <div id={bodyId} data-testid="location-sheet-body" className="wf-loc-body"
      hidden={!expanded}>
      {/* The score bars — the drill-down superset gap this plan closes. The peek one
          layer up already shows these two numbers; a reader who clicks through to this
          deeper surface must see AT LEAST what the peek showed, never less. Above the
          prose, matching the peek's own order (bars, then clause). Rendered only when
          at least one score is non-null — never an empty track, the same silence rule
          the rest of this sheet follows. */}
      <RowScores fierySky={row.fierySky} goldenHour={row.goldenHour} />
      {/* The light line — Phase 2 of the same superset plan. Golden and blue hour for
          THIS location, THIS date, THIS event, in the order they happen: blue then
          golden at a sunrise, golden then blue at a sunset. The map marker's popup has
          shown these for a long time and no Plan surface did, so the deepest Plan
          surface was the one place a reader could see a rating for a window without
          being told when its light actually is. Between the bars and the prose because
          it is a fact about the window, where the prose is a read of it. */}
      <RowLight light={row.light} />
      {/* The tide-fit block (T5, design spec §4) — after the light times, the same relative
          position the map callout keeps it in.
          `TideFitBlock` itself is the unmeasured-facts guard: null renders nothing,
          never a "no tide fact" line. The jump inside it FOCUSES a later row on THIS
          sheet rather than moving the map underneath it (see `focusRow` in the sheet) — the
          sheet is the destination of two doors and must not move the surface beneath
          it while it is open. */}
      <TideFitBlock
        fact={facts.tideFact}
        want={tide.want}
        nextFitRow={facts.nextFitRow}
        onSelectEv={(target) => onFocusRow(target.key)}
        horizonWord={tide.horizonWord}
        combinedRating={row.rating}
      />
      {/* The eclipse spot line (L7) — a sibling block right after the tide-fit block,
          the same "one look, two hosts" component the map callout mounts. Renders
          nothing without a served sight for this row's own window. */}
      <EclipseSpotLine sight={facts.eclipseSight} />
      <RowWhy row={row} scoresLocked={reader.scoresLocked} outsidePicks={reader.outsidePicks} />
      {/* Overlay convergence C2: the forecast detail the overlay popup showed. Mounted
          only while the row is open, so its lazy detail fetch happens when a reader
          opens a window and never for rows nobody looked at. */}
      {expanded && facts.forecastRow && (
        <LocationSheetFacts
          forecast={facts.forecastRow}
          eventType={row.targetType}
          isPro={reader.isPro}
          triageSuperseded={row.rating != null}
          slot={row.weather}
        />
      )}
    </div>
  );
}

RowBody.propTypes = {
  row: PropTypes.object.isRequired,
  bodyId: PropTypes.string.isRequired,
  expanded: PropTypes.bool.isRequired,
  facts: PropTypes.object.isRequired,
  tide: PropTypes.shape({ want: PropTypes.array, horizonWord: PropTypes.string }).isRequired,
  reader: PropTypes.shape({
    scoresLocked: PropTypes.bool, outsidePicks: PropTypes.bool, isPro: PropTypes.bool,
  }).isRequired,
  onFocusRow: PropTypes.func.isRequired,
};

/**
 * One window row of the four-day sheet: the toggle, the row's Met Office warnings (outside the disclosure button, on
 * their own line) and the body. The tide-fit block's own fact for THIS row is the same
 * `buildTideAlignmentIndex`/`lookupForWindow` join the map callout reads, keyed id-first like every other join on this
 * sheet; the eclipse line's is the same join over `buildEclipseIndex`.
 *
 * @param {object} props
 * @param {object} props.row the sheet row
 * @param {number} props.rowIndex its position among the shown rows
 * @param {boolean} props.expanded whether the row is open
 * @param {Function} props.onToggle flips a row, called with the row's key
 * @param {Function} props.onFocusRow opens and focuses a later row, called with the row's key
 * @param {?string} props.bestKey `sheet.bestKey`
 * @param {{spot: ?object, location: ?object}} props.place the heat spot and its roster record
 * @param {{index: ?object, scanRows: object[], want: ?(string[]), horizonWord: string}} props.tide
 * @param {?object} props.eclipseIndex `buildEclipseIndex`'s result
 * @param {{scoresLocked: boolean, outsidePicks: boolean, isPro: boolean}} props.reader the reader's states
 * @param {?string} props.drive the formatted drive duration
 * @param {Array<object>} props.warnings this row's Met Office warnings
 * @param {?string} props.warningsHref the Met Office link the chips carry
 * @returns {React.ReactElement}
 */
export default function LocationSheetRow({
  row, rowIndex, expanded, onToggle, onFocusRow, bestKey, place, tide, eclipseIndex, reader, drive,
  warnings, warningsHref,
}) {
  const facts = rowFactsOf(row, rowIndex, place, tide, eclipseIndex);
  const bodyId = `location-sheet-body-${row.key}`;
  return (
    <div className="wf-loc-row" data-testid="location-sheet-row"
      data-window={row.key} data-best={row.key === bestKey ? 'true' : undefined}
      // The design's "rows at 2★ or below get opacity .62", with two exclusions.
      //
      // Keyed on a RATING THAT EXISTS, never on the absence of one: an unrated row is one
      // nothing has looked at, which is a different statement from a poor one — the same
      // distinction the badge itself draws by being omitted rather than greyed. Dimming
      // it would turn "unknown" into "poor" in the visual channel while the row's own
      // words still say "Not scored yet".
      //
      // ⚠️ And never the row this sheet LEADS with. `bestKey` is a max over this one
      // location's own windows, so a place whose every window is poor still has a best
      // one — and the sheet opens that row expanded, under a gold border and an undimmed
      // `◎ best here` tag. Dimming it puts three treatments in contradiction on one row
      // and, measured, drops the departure line to 4.38:1 where the best row's gold wash
      // and a hover meet (`index.css` carries the arithmetic). "The best of a poor week"
      // is what the ramp chip already says.
      //
      // `index.css` carries what the treatment is and why it is not the design's number.
      data-dim={dimOf(row, bestKey)}>
      <RowToggle
        row={row}
        expanded={expanded}
        bodyId={bodyId}
        onToggle={onToggle}
        bestKey={bestKey}
        outsidePicks={reader.outsidePicks}
        drive={drive}
      />
      {/* The row's Met Office warnings, outside the disclosure button (a chip is a link) and on
          their own line, so they are never read as part of the rating beside them. */}
      <WarningChips
        warnings={warnings}
        href={warningsHref}
        testId="location-sheet-warnings"
        className="px-2.5 pb-2"
      />
      <RowBody
        row={row}
        bodyId={bodyId}
        expanded={expanded}
        facts={facts}
        tide={tide}
        reader={reader}
        onFocusRow={onFocusRow}
      />
    </div>
  );
}

LocationSheetRow.propTypes = {
  row: PropTypes.object.isRequired,
  rowIndex: PropTypes.number.isRequired,
  expanded: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  onFocusRow: PropTypes.func.isRequired,
  bestKey: PropTypes.string,
  place: PropTypes.shape({ spot: PropTypes.object, location: PropTypes.object }).isRequired,
  tide: PropTypes.shape({
    index: PropTypes.object,
    scanRows: PropTypes.array,
    want: PropTypes.array,
    horizonWord: PropTypes.string,
  }).isRequired,
  eclipseIndex: PropTypes.object,
  reader: PropTypes.shape({
    scoresLocked: PropTypes.bool, outsidePicks: PropTypes.bool, isPro: PropTypes.bool,
  }).isRequired,
  drive: PropTypes.string,
  warnings: PropTypes.array,
  warningsHref: PropTypes.string,
};
