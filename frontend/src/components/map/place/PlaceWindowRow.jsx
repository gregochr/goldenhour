import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useTripPlans } from '../../../context/TripPlanContext.jsx';
import { useRowFocusRescue } from '../../../hooks/useRowFocusRescue.js';
import { shortDow } from '../../../utils/locationSheet.js';
import { kindWord, spokenWindow } from '../../../utils/placeCard.js';
import { speaksWords } from '../../../utils/ratingFace.js';
import VerdictMark, { RuledOutMark } from '../../shared/VerdictMark.jsx';

/** The sun or moon of a solar cell; a night or high-water cell prints its word instead. */
function cellMark(row) {
  if (row.kind !== 'solar') return kindWord(row);
  return row.eventType === 'SUNRISE' ? '☀' : '☾';
}

/** A rated cell's mark, or for a ruled-out place the mark a rated Poor wears. */
function CellMark({ ruledOut = false, rating = null, eventType }) {
  return ruledOut ? <RuledOutMark /> : <VerdictMark rating={rating} eventType={eventType} />;
}

CellMark.propTypes = { ruledOut: PropTypes.bool, rating: PropTypes.number, eventType: PropTypes.string };

/** Whether a cell has no answer yet. */
function isAwaiting(cell) {
  return cell.state === 'loading' || cell.state === 'retry';
}

/**
 * One window of the row: the day, its sun or moon, this place's rating mark or stars (or what stands in for them), the
 * best dot, and ✓ where the reader has planned this place for the window.
 */
function Cell({ cell, planned, onPick }) {
  const {
    row, text, spoken, current, best, state, rating, ruledOut,
  } = cell;
  const marked = (state === 'rating' || ruledOut) && speaksWords(row);
  const name = [spokenWindow(row), spoken, best ? 'best here' : null, planned ? 'in your plan' : null]
    .filter(Boolean).join(', ');
  return (
    <button
      type="button"
      className="wf-pw-cell"
      data-testid="map-callout-window"
      data-ev-id={row.id}
      data-state={state}
      aria-current={current ? 'true' : undefined}
      onClick={() => onPick(cell)}
    >
      {/* The name is the hidden words, not an `aria-label`: the marks and stars on show are not words to read out. */}
      <span className="sr-only">{name}</span>
      {/* The ✓ shares the day's line, so a planned cell is no taller than the others. */}
      <span className="wf-pw-day" aria-hidden="true">
        {`${shortDow(row.date) ?? ''} ${cellMark(row)}`.trim()}
        {planned && <span className="wf-plan-tick wf-pw-tick" data-testid="map-callout-planned">{' ✓'}</span>}
      </span>
      <span className={`wf-pw-value${state === 'rating' || ruledOut ? '' : ' quiet'}`} aria-hidden="true">
        {marked ? <CellMark ruledOut={ruledOut} rating={rating} eventType={row.eventType} /> : text}
      </span>
      {best && <i className="wf-pw-dot" data-testid="map-callout-best-dot" aria-hidden="true" />}
    </button>
  );
}

Cell.propTypes = {
  cell: PropTypes.shape({
    row: PropTypes.shape({
      id: PropTypes.string, kind: PropTypes.string, eventType: PropTypes.string, date: PropTypes.string,
    }).isRequired,
    state: PropTypes.string.isRequired,
    text: PropTypes.string,
    rating: PropTypes.number,
    ruledOut: PropTypes.bool,
    spoken: PropTypes.string,
    current: PropTypes.bool,
    best: PropTypes.bool,
  }).isRequired,
  planned: PropTypes.bool.isRequired,
  onPick: PropTypes.func.isRequired,
};

/** An arrow of the row, disabled (not removed) at its end so focus never falls. */
function Arrow({ direction, target, onPick }) {
  const next = direction === 1;
  return (
    <button
      type="button"
      className="wf-pw-arrow"
      data-testid={next ? 'map-callout-window-next' : 'map-callout-window-prev'}
      aria-label={next ? 'Next window here' : 'Previous window here'}
      aria-disabled={target ? undefined : 'true'}
      onClick={() => { if (target) onPick(target); }}
    >
      <span aria-hidden="true">{next ? '›' : '‹'}</span>
    </button>
  );
}

Arrow.propTypes = {
  direction: PropTypes.oneOf([-1, 1]).isRequired,
  target: PropTypes.object,
  onPick: PropTypes.func.isRequired,
};

/**
 * The place card's own row of windows (docs/engineering/one-place-card-plan.md §5): a cell per sunrise and sunset
 * (and night this place is rated for), stepped with ‹ › or pressed. It keeps the card on the same place, moves only
 * its own scroll to show the window on screen, and announces a step politely.
 *
 * @param {object} props
 * @param {object[]} props.cells {@code buildPlaceCells}' list
 * @param {function(object): void} props.onPick chooses a window's row
 * @param {{current: ?HTMLElement}} props.fallbackRef where focus goes when the focused cell leaves the row
 * @param {?number} [props.locationId] the place, for the ✓ on its planned windows
 */
export default function PlaceWindowRow({ cells, onPick, fallbackRef, locationId = null }) {
  const { isPlanned } = useTripPlans();
  const scrollerRef = useRef(null);
  const [said, setSaid] = useState('');
  // The window stepped to while it was still loading: its answer is announced once, when it arrives on screen.
  const [awaited, setAwaited] = useState(null);
  const rescue = useRowFocusRescue({ active: true, rowIds: cells.map((c) => c.row.id), fallbackRef });
  const at = cells.findIndex((c) => c.current);
  const currentId = at >= 0 ? cells[at].row.id : null;

  const onScreen = at >= 0 ? cells[at] : null;
  if (awaited != null && onScreen?.row.id === awaited && !isAwaiting(onScreen)) {
    setAwaited(null);
    setSaid(`${spokenWindow(onScreen.row)}, ${onScreen.spoken}`);
  }

  useEffect(() => {
    const scroller = scrollerRef.current;
    const cell = scroller?.querySelector('[aria-current="true"]');
    // The row's own scroll only: `scrollIntoView` would move the card and the page too.
    // The window before stays whole on the left, so only the far end of the row is ever cut.
    if (cell) scroller.scrollLeft = (cell.previousElementSibling ?? cell).offsetLeft;
  }, [currentId, cells.length]);

  const pick = (cell) => {
    if (cell.current) return;
    setSaid(`${spokenWindow(cell.row)}, ${cell.spoken}`);
    setAwaited(isAwaiting(cell) ? cell.row.id : null);
    onPick(cell.row);
  };
  return (
    <div className="wf-pw" data-testid="map-callout-window-row" role="group" aria-label="Sunrises and sunsets here">
      <Arrow direction={-1} target={at > 0 ? cells[at - 1] : null} onPick={pick} />
      <div
        ref={scrollerRef}
        className="wf-pw-cells"
        onFocus={rescue.onFocus}
        onBlur={rescue.onBlur}
        onPointerDown={rescue.onPointerDown}
      >
        {cells.map((cell) => (
          <Cell
            key={cell.row.id}
            cell={cell}
            planned={cell.row.kind === 'solar' && isPlanned(cell.row.date, cell.row.eventType, locationId)}
            onPick={pick}
          />
        ))}
      </div>
      <Arrow direction={1} target={at >= 0 ? (cells[at + 1] ?? null) : null} onPick={pick} />
      <span className="sr-only" aria-live="polite" data-testid="map-callout-window-said">{said}</span>
    </div>
  );
}

PlaceWindowRow.propTypes = {
  cells: PropTypes.arrayOf(PropTypes.object).isRequired,
  onPick: PropTypes.func.isRequired,
  fallbackRef: PropTypes.shape({ current: PropTypes.any }),
  locationId: PropTypes.number,
};
