import PropTypes from 'prop-types';
import { KindChip, RatedCell } from './WindowControl.jsx';
import TopicIcon from './TopicIcon.jsx';
import ProUpsellDoor, { AURORA_UPSELL_BODY, AURORA_UPSELL_HEADING } from '../shared/ProUpsell.jsx';
import Chevron from '../shared/Chevron.jsx';
import RowClock from './RowClock.jsx';
import {
  isHighWaterRow, laterCellKind, laterRowView, listDoorLabel, pastDayHeading,
  peekButtonClass, rowDayLabel, tidePulseClass, verdictWord,
} from './mapPeekSheetModel.js';
import BestWord from './BestWord.jsx';

/**
 * The stateless pieces of the phone peek sheet (`MapPeekSheet.jsx`): its three buttons and the Windows
 * section's rows. Every hook, ref, effect and caller handler stays in `MapPeekSheet.jsx`; these only lay
 * out what they are handed (`mapPeekSheetModel.js` makes the decisions).
 */

/**
 * A peek button was pressed: take focus first (S2), then run its handler. Safari and iOS do not focus a
 * button a pointer pressed, so a field, ✕ or pick card inside an expanded Ask that the press is about to
 * unmount would otherwise take focus to {@code <body>} with it; a button that already holds focus (a key)
 * is unaffected.
 *
 * @param {object} event the click
 * @param {?Function} handler the button's own press handler
 */
export function pressAndFocus(event, handler) {
  event.currentTarget.focus({ preventScroll: true });
  handler?.(event);
}

/**
 * The "Other windows" peek button.
 *
 * @param {object} props
 * @param {*} props.buttonRef the button's own ref
 * @param {?string} props.section the open section
 * @param {Function} props.onPress the press handler
 * @param {React.ReactNode} props.content the value line
 * @param {?string} [props.nightName] a rated night row's name, printed in the caption's place; "Other windows" is then
 *        spoken only
 */
export function PeekWindowsButton({ buttonRef, section, onPress, content, nightName = null }) {
  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid="wf-map-peek-btn-win"
      className={peekButtonClass('wf-map-peek-btn', section === 'win')}
      aria-expanded={section === 'win'}
      aria-controls="wf-map-peek-body"
      onClick={(event) => pressAndFocus(event, onPress)}
    >
      {/* Tapping the ACTIVE button collapses. The key is fixed ("Other windows", like Tide's): the name never
          carries a close word, `aria-expanded` carries the state and the chevron (docked at the bottom, so
          it points up when closed) is the visible cue (ui-controls-plan.md C3). */}
      <span className="wf-map-peek-k">
        {nightName ? (
          <>
            <span className="sr-only">Other windows </span>
            <span className="wf-map-peek-k-night">{nightName}</span>
          </>
        ) : 'Other windows'}
        <Chevron open={section === 'win'} docked="bottom" size={12} />
      </span>
      <span className="wf-map-peek-v">{content}</span>
    </button>
  );
}

PeekWindowsButton.propTypes = {
  buttonRef: PropTypes.any,
  section: PropTypes.string,
  onPress: PropTypes.func,
  content: PropTypes.node,
  nightName: PropTypes.string,
};

/**
 * The Tide peek button.
 *
 * @param {object} props
 * @param {*} props.buttonRef the button's own ref
 * @param {?string} props.section the open section
 * @param {boolean} props.tidePulse whether its one-shot pulse class is drawn
 * @param {Function} props.onPress the press handler
 * @param {?Function} props.onPulseEnd the pulse animation's end handler
 * @param {?Function} props.onFocus the button's focus handler
 * @param {?Function} props.onBlur the button's blur handler
 * @param {React.ReactNode} props.content the value line
 */
export function PeekTideButton({
  buttonRef, section, tidePulse, onPress, onPulseEnd, onFocus, onBlur, content,
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid="wf-map-peek-btn-tide"
      className={peekButtonClass('wf-map-peek-btn wf-map-peek-btn-tide', section === 'tide', tidePulseClass(tidePulse))}
      aria-expanded={section === 'tide'}
      aria-controls="wf-map-peek-body"
      onClick={(event) => pressAndFocus(event, onPress)}
      onAnimationEnd={onPulseEnd}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {/* Fixed key — unlike Other windows, Tide never swaps to CLOSE (design README "Peek
          row" table gives it one key throughout). */}
      <span className="wf-map-peek-k">Tide</span>
      <span className="wf-map-peek-v">{content}</span>
    </button>
  );
}

PeekTideButton.propTypes = {
  buttonRef: PropTypes.any,
  section: PropTypes.string,
  tidePulse: PropTypes.bool,
  onPress: PropTypes.func,
  onPulseEnd: PropTypes.func,
  onFocus: PropTypes.func,
  onBlur: PropTypes.func,
  content: PropTypes.node,
};

/**
 * The Layers peek button.
 *
 * @param {object} props
 * @param {*} props.buttonRef the button's own ref
 * @param {?string} props.section the open section
 * @param {Function} props.onPress the press handler
 */
export function PeekLayersButton({ buttonRef, section, onPress }) {
  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid="wf-map-peek-btn-lay"
      className={peekButtonClass('wf-map-peek-btn wf-map-peek-btn-lay', section === 'lay')}
      aria-expanded={section === 'lay'}
      aria-controls="wf-map-peek-body"
      onClick={(event) => pressAndFocus(event, onPress)}
    >
      <span className="wf-map-peek-k">Layers</span>
      <span className="wf-map-peek-v" aria-hidden="true">&#9776;</span>
    </button>
  );
}

PeekLayersButton.propTypes = {
  buttonRef: PropTypes.any,
  section: PropTypes.string,
  onPress: PropTypes.func,
};

/**
 * The drive-tier line over the verdict words (reach-scoped-card-plan R3, D6): printed short, spoken long.
 *
 * @param {{lines: {printed: string, spoken: string}}} props the two strings
 */
export function PeekScopeLine({ lines }) {
  return (
    <div className="wf-map-peek-scope" data-testid="wf-map-peek-scope">
      <span aria-hidden="true">{lines.printed}</span>
      <span className="sr-only">{lines.spoken}</span>
    </div>
  );
}

PeekScopeLine.propTypes = {
  lines: PropTypes.shape({ printed: PropTypes.string, spoken: PropTypes.string }).isRequired,
};

/** The EARLIER group's header. */
export function PeekEarlierHeader() {
  return (
    <div data-testid="wf-map-peek-earlier" className="wf-map-peek-earlier">
      Earlier
      <span className="wf-map-peek-earlier-hint">rate how it went</span>
    </div>
  );
}

/**
 * A quiet line in the sheet's EARLIER group: the day that loaded empty, or the day that failed to load.
 *
 * @param {object} props
 * @param {string} props.line the sentence
 * @param {string} [props.testId] which of the two it is, for tests
 */
export function PeekNoStoredLine({ line, testId = 'wf-map-peek-none' }) {
  return <div data-testid={testId} className="wf-map-peek-none">{line}</div>;
}

PeekNoStoredLine.propTypes = { line: PropTypes.string.isRequired, testId: PropTypes.string };

/**
 * The EARLIER group's Load row.
 *
 * @param {object} props
 * @param {string} props.olderDayLabel the day the row fetches
 * @param {boolean} props.loading whether a fetch is under way (disables the row)
 * @param {?Function} props.onLoad the press
 */
export function PeekLoadRow({ olderDayLabel, loading, onLoad }) {
  return (
    <button
      type="button"
      data-testid="wf-map-peek-load"
      className="wf-map-peek-wr wf-map-peek-load"
      disabled={loading}
      onClick={onLoad}
    >
      <span className="wf-hc-sun wf-win-load-chip" aria-hidden="true">&#8593;</span>
      <span className="wf-map-peek-load-txt">
        <b className="wf-win-load-title">{`Load ${olderDayLabel}`}</b>
        {' '}
        <span className="wf-win-load-sub">
          {`or press ‹ past the oldest window · fetches ${olderDayLabel}`}
        </span>
      </span>
    </button>
  );
}

PeekLoadRow.propTypes = {
  olderDayLabel: PropTypes.string.isRequired,
  loading: PropTypes.bool.isRequired,
  onLoad: PropTypes.func,
};

/**
 * One past row inside an EARLIER day.
 *
 * @param {object} props
 * @param {object} props.row the event row
 * @param {?string} props.activeId the row id on screen
 * @param {Function} props.onSelect picks the row
 * @param {?Map<string, number>} props.ratedCounts row id to rated-location count
 * @param {?string} props.auroraAlertNight the night the aurora alert describes
 * @param {?string} props.auroraAlertLevel its level
 */
export function PeekPastRow({ row, activeId, onSelect, ratedCounts, auroraAlertNight, auroraAlertLevel }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={row.id === activeId}
      data-testid="wf-map-peek-win-row"
      data-ev-id={row.id}
      data-past="true"
      className={`wf-map-peek-wr${row.id === activeId ? ' on' : ''}`}
      onClick={() => onSelect(row)}
    >
      <KindChip row={row} auroraAlertNight={auroraAlertNight} auroraAlertLevel={auroraAlertLevel} />
      <span className="wf-map-peek-wr-day wf-map-peek-wr-pasttime">
        <span className="sr-only">{`${rowDayLabel(row)} `}</span>
        <RowClock time={row.time} pending={row.timePending} />
      </span>
      {/* `{n} rated` / `Not rated` where a verdict would be (outcome-rating-plan.md §2 #6),
          the dropdown's own cell. Unknown to the reader's ratings yet: the pill's own `PAST`
          tag, which states only what is known of the row. */}
      <span className="wf-map-peek-wr-verdict">
        {ratedCounts?.has(row.id)
          ? <RatedCell ratedCount={ratedCounts.get(row.id)} />
          : <span className="wf-win-past" data-testid="wf-map-peek-wr-past">Past</span>}
      </span>
    </button>
  );
}

PeekPastRow.propTypes = {
  row: PropTypes.object.isRequired,
  activeId: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  ratedCounts: PropTypes.instanceOf(Map),
  auroraAlertNight: PropTypes.string,
  auroraAlertLevel: PropTypes.string,
};

/**
 * One EARLIER day: its sub-header and its past rows.
 *
 * @param {object} props
 * @param {{date: *, rows: Array<object>}} props.day the day group
 * @param {object} props.rowProps the rest of {@link PeekPastRow}'s props
 */
export function PeekPastDay({ day, rowProps }) {
  return (
    <div>
      <div data-testid="wf-map-peek-sub" className="wf-map-peek-sub">
        {pastDayHeading(day)}
      </div>
      {day.rows.map((row) => (
        <PeekPastRow key={row.id} row={row} {...rowProps} />
      ))}
    </div>
  );
}

PeekPastDay.propTypes = {
  day: PropTypes.shape({ date: PropTypes.any, rows: PropTypes.array }).isRequired,
  rowProps: PropTypes.object.isRequired,
};

/**
 * The cell where a later row's verdict goes.
 *
 * @param {object} props
 * @param {object} props.row the event row
 * @param {boolean} props.night whether it is a night row
 * @param {?object} props.verdict its verdict
 * @param {boolean} props.shaped whether the body was shaped by the reader's picks
 */
export function PeekLaterCell({ row, night, verdict, shaped }) {
  const kind = laterCellKind(row, night, verdict, shaped);
  if (kind === 'best') {
    return (
      <b className="wf-map-peek-wr-verdict" data-testid="wf-map-peek-wr-best-of-night">
        <BestWord rating={row.bestRating} eventType={row.eventType} />
      </b>
    );
  }
  // A shaped body (sub-regions S5a-2) draws no dash: an unscored night there may be one whose
  // places are outside the reader's sub-regions, which is not "unscored".
  if (kind === 'none') return null;
  if (kind === 'hw') {
    // No score on the High-water row: a dash and the bolt (aria-hidden), like the week menu.
    return (
      <span className="wf-map-peek-wr-verdict wf-map-peek-wr-unscored" data-testid="wf-map-peek-wr-hw">
        &mdash;
        {' '}
        <span className="wf-win-row-bigseas" aria-hidden="true"><TopicIcon type="BIG_SEAS" className="wf-topic-ico-inline" /></span>
      </span>
    );
  }
  if (kind === 'verdict') {
    return (
      <b className="wf-map-peek-wr-verdict" data-tier={verdict.tier}>
        {verdictWord(verdict.tier)}
      </b>
    );
  }
  return <span className="wf-map-peek-wr-verdict wf-map-peek-wr-unscored">&mdash;</span>;
}

PeekLaterCell.propTypes = {
  row: PropTypes.object.isRequired,
  night: PropTypes.bool.isRequired,
  verdict: PropTypes.shape({ tier: PropTypes.string }),
  shaped: PropTypes.bool.isRequired,
};

/**
 * One row of the flat (not past) list.
 *
 * @param {object} props
 * @param {object} props.row the event row
 * @param {?Map<string, object>} props.verdicts row id to verdict
 * @param {?string} props.activeId the row id on screen
 * @param {Function} props.onSelect picks the row
 * @param {boolean} props.shaped whether the body was shaped by the reader's picks
 * @param {?string} props.auroraAlertNight the night the aurora alert describes
 * @param {?string} props.auroraAlertLevel its level
 */
export function PeekLaterRow({ row, verdicts, activeId, onSelect, shaped, auroraAlertNight, auroraAlertLevel }) {
  const { night, verdict } = laterRowView(row, verdicts);
  return (
    <button
      type="button"
      role="option"
      aria-selected={row.id === activeId}
      data-testid="wf-map-peek-win-row"
      data-ev-id={row.id}
      className={`wf-map-peek-wr${row.id === activeId ? ' on' : ''}`}
      onClick={() => onSelect(row)}
    >
      <KindChip row={row} auroraAlertNight={auroraAlertNight} auroraAlertLevel={auroraAlertLevel} />
      <span className="wf-map-peek-wr-day">
        {rowDayLabel(row)}
        {/* The daylight High-water row (hot-topics-by-day M3): the bolt is decoration, so the
            row's name carries the fact itself. */}
        {isHighWaterRow(row) && <span className="sr-only">, big seas</span>}
      </span>
      <span className="wf-map-peek-wr-time">
        <RowClock time={row.time} pending={row.timePending} />
      </span>
      <PeekLaterCell row={row} night={night} verdict={verdict} shaped={shaped} />
    </button>
  );
}

PeekLaterRow.propTypes = {
  row: PropTypes.object.isRequired,
  verdicts: PropTypes.instanceOf(Map),
  activeId: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  shaped: PropTypes.bool.isRequired,
  auroraAlertNight: PropTypes.string,
  auroraAlertLevel: PropTypes.string,
};

/**
 * The drilldown's only phone entry.
 *
 * @param {{onOpen: Function}} props the press
 */
export function PeekDrilldownRow({ onOpen }) {
  return (
    <button
      type="button"
      data-testid="wf-map-peek-drilldown"
      className="wf-map-peek-wr wf-map-peek-drilldown"
      aria-haspopup="dialog"
      onClick={onOpen}
    >
      <span aria-hidden="true">&#9636; </span>
      This window, region by region
    </button>
  );
}

PeekDrilldownRow.propTypes = { onOpen: PropTypes.func.isRequired };

/**
 * "See all N" (glance-to-map-plan.md G1): the ranked spot list for the window on screen, the phone's door to the
 * button the desktop Map carries beside Regions. A row in this section, never a fifth peek button. Hosted by the
 * shell in a bottom sheet. Withheld where no card exists (the caller passes null).
 *
 * @param {{listDoor: {count: number, onOpen: Function}}} props the door
 */
export function PeekListDoorRow({ listDoor }) {
  return (
    <button
      type="button"
      data-testid="wf-map-peek-list"
      className="wf-map-peek-wr wf-map-peek-drilldown"
      aria-haspopup="dialog"
      onClick={listDoor.onOpen}
    >
      <span aria-hidden="true">&#9776; </span>
      {listDoorLabel(listDoor)}
    </button>
  );
}

PeekListDoorRow.propTypes = {
  listDoor: PropTypes.shape({ count: PropTypes.number.isRequired, onOpen: PropTypes.func.isRequired }).isRequired,
};

/**
 * The Lite aurora door (aurora-pro-door-plan.md §2.2): after the list and its drilldown row, before the
 * topics strip so it sits next to the aurora hot topic. Not inside the listbox: it is no option.
 *
 * @param {{auroraDoor: {label: string}}} props the door
 */
export function PeekAuroraDoor({ auroraDoor }) {
  return (
    <div data-testid="wf-map-peek-aurora-door" className="wf-map-peek-aurora-door">
      <ProUpsellDoor
        label={auroraDoor.label}
        heading={AURORA_UPSELL_HEADING}
        body={AURORA_UPSELL_BODY}
        testIdPrefix="wf-aurora-upsell"
        className="wf-pro-upsell-door--inline"
        // Focus must fall to <body> when the section closes: `PeekBody`'s fallback acts only there.
        skipUnmountHandoff
        guide={{ section: 'auroraMap' }}
      />
    </div>
  );
}

PeekAuroraDoor.propTypes = {
  auroraDoor: PropTypes.shape({ label: PropTypes.string.isRequired }).isRequired,
};
