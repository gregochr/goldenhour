import React, { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import useTopicStrip from '../../hooks/useTopicStrip.js';
import { useStripFocusGuard } from '../../hooks/useTopicStripEffects.js';
import { StripHeader } from './MapTopicStripHeader.jsx';
import { TopicStripGrid } from './MapTopicStripGrid.jsx';
import {
  TOPIC_STRIP_OPEN_SHEET_KEY, doorFor, resolveStripProps,
} from './mapTopicStripModel.js';

export { TOPIC_STRIP_OPEN_SHEET_KEY };

/**
 * The Map tab's four-day hot-topics strip (hot-topics-by-day-plan §3 M2; handoff §2C): which topic
 * is on which of the next eight windows, today to +3, sunrise and sunset.
 *
 * <p>A flex child of {@code .wf-map-chrome-bl}, BEFORE the tide strip, never separately positioned,
 * so the legend chip above clears it by flex order and the label layers' bottom-left obstacle grows
 * to include it. The panel variant is desktop and tablet only; the phone mounts the {@code sheet} variant inside the peek sheet (M4).
 *
 * <p><b>The grid.</b> Eight columns by DATE, one row per topic from {@code fourDayGrid} (the served
 * index, never badges). A topic on contiguous windows is one bar. Every grid item is explicitly
 * placed ({@code grid-area}). Bars carry no text, so their accessible names start with the row's
 * visible label (WCAG 2.5.3) and then say which windows and where a press goes. A column with no EV
 * row, and a past column of today, are drawn but cannot be pressed.
 *
 * <p><b>Collapse.</b> The panel variant starts collapsed and its open state is OWNED BY {@code MapView}
 * ({@code open} / {@code onOpenChange}, session-only, the tide strip's precedent: the pane is never
 * unmounted, so no storage; collapse-and-topic-pips-plan.md §1). Collapsed, the header is the tide strip's
 * collapsed row: the label {@code HOT TOPICS}, one day group per forecast day with up to three topic dots
 * ({@link topicDays}), and the shared {@code Open ▴} button; {@code none ahead} replaces the groups when no
 * topic is in the four days. A day with a topic window to open is a button that calls {@code onJumpToDay}
 * (desktop and tablet only; the panel stays collapsed). Rendered bare (no {@code open} prop) the panel keeps
 * its own in-memory state, default collapsed. The sheet variant keeps its {@code localStorage} preference
 * ({@link TOPIC_STRIP_OPEN_SHEET_KEY}) and its plain header button.
 *
 * <p><b>Held.</b> {@code held} (an open tide strip is showing) draws the strip closed but leaves the
 * header pressable: a press records the open state and calls {@code onOpenHeld}; the strip does NOT open
 * itself, it opens when the owner re-renders with {@code held} false (topic-strip-tide-yield-plan). The
 * sheet variant ignores {@code held}.
 *
 * <p><b>Focus.</b> A press that MOVES the window parks focus on the strip root (kept mounted,
 * {@code tabIndex -1}) BEFORE it changes it, the tide strip's {@code focusAfterJump} order, because the
 * press can unmount the very button pressed. A toggle or a press in place leaves focus where it is
 * (the control stays mounted). If focus is inside the grid when the grid goes away (the strip is closed
 * from elsewhere) it moves to the header, and when the whole strip unmounts it goes to
 * {@code fallbackFocus}, so it is never dropped to {@code <body>}.
 *
 * @param {object} props
 * @param {object} props.grid {@code fourDayGrid}'s result
 * @param {?string} props.selectedType the selected topic type, or null
 * @param {Array<string>} props.currentTypes the topic types that are chips on the window on screen
 * @param {boolean} [props.open] panel only: the open state, owned by the caller; omitted, the panel keeps its
 *   own (default collapsed)
 * @param {?Function} [props.onOpenChange] panel only: {@code (next: boolean) => void}, the reader opened or closed it
 * @param {?Function} [props.onJumpToDay] panel only: {@code (row, message) => void}, a day dot was pressed;
 *   {@code row} is the EV row to select (the window control's own path), {@code message} the words to announce
 * @param {boolean} [props.held] draw closed but pressable (the tide strip is open); panel only
 * @param {string} [props.heldReason] what holds it, in words: "the tide strip"
 * @param {?Function} [props.onOpenHeld] called when the reader presses the header while held
 * @param {?Function} [props.onCloseYielded] called when the reader closes an open strip
 * @param {Function} props.onToggleType {@code (type) => void}: toggle the topic where the reader is
 * @param {Function} props.onPick {@code (type, row, message) => void}: select the topic; {@code row} is
 *   the EV row to move to (null to stay), {@code message} the sentence to announce after a move
 * @param {?Function} [props.onSelectHw] {@code (row, message) => void}: a press on a day's High-water tick moves
 *   to that daylight High-water EV row (the tick sits on the Big seas row, over the day's two columns)
 * @param {?Function} [props.onHeightChange] called with the strip's height in px, null on unmount
 * @param {?Function} [props.fallbackFocus] where focus goes if the strip unmounts holding it
 * @param {'panel'|'sheet'} [props.variant] {@code 'sheet'} (M4, phone only) is the same grid inside the peek
 *   sheet's Windows body: full width, 78px label column, no frame-height default (it starts closed when no
 *   preference is stored (unless {@code openByDefault}), no height report, its own storage key
 *   ({@link TOPIC_STRIP_OPEN_SHEET_KEY}), and a scroll into view when the reader opens it. The model, names and
 *   presses are the panel's own.
 * @param {boolean} [props.openByDefault] sheet only: start OPEN when no preference is stored (the phone's
 *   big-seas days, where the chips row is hidden and this is the way to topics)
 * @param {Array<string>} [props.lockedTopicTypes] the types that are a Pro map view for this reader (the tide
 *   topics, for LITE; docs/engineering/tide-pro-gate-plan.md §6.2). A press on a locked row never moves the
 *   window or picks: it parks focus on the strip and calls {@code onToggleType(type, stripRoot)}, so the owner
 *   can open the upsell and return focus to the strip. The row's name says it is a Pro map view.
 * @param {boolean} [props.upsellOpen] whether the upsell is open (a locked row's {@code aria-expanded})
 * @param {string} [props.upsellId] the popover's id, while open ({@code aria-controls})
 * @param {boolean} [props.doorPopup] false on the phone, where the door opens a sheet section, not a dialog
 * @param {boolean} [props.doorDisabled] a locked door with nothing to open (phone, no coastal spot in view)
 */
export default function MapTopicStrip(props) {
  const p = resolveStripProps(props);
  const [node, setNode] = useState(null);
  const headerRef = useRef(null);
  useStripFocusGuard(node, headerRef, p.fallbackFocus);
  const strip = useTopicStrip(p, node);
  const { inSheet, open } = strip;

  return (
    <div
      ref={setNode}
      tabIndex={-1}
      role="group"
      aria-label="Hot topics, next four days"
      className={`wf-topic-strip${inSheet ? ' wf-topic-strip-sheet' : ''}`}
      data-variant={inSheet ? 'sheet' : undefined}
      data-testid="wf-topic-strip"
      data-open={open ? 'true' : 'false'}
    >
      <StripHeader
        inSheet={inSheet}
        grid={p.grid}
        open={open}
        headerRef={headerRef}
        gridId={strip.gridId}
        describedBy={strip.describedBy}
        onToggle={strip.toggleOpen}
        onPressDay={strip.presses.day}
      />
      {strip.isHeld && p.heldReason && (
        <span id={strip.heldId} className="sr-only" data-testid="wf-topic-strip-held-reason">
          {`Opening it collapses ${p.heldReason}`}
        </span>
      )}
      {open && (
        <TopicStripGrid
          grid={p.grid}
          gridId={strip.gridId}
          inSheet={inSheet}
          selection={{
            selectedType: p.selectedType, currentTypes: p.currentTypes, lockedTopicTypes: p.lockedTopicTypes,
          }}
          door={doorFor(p)}
          presses={strip.presses}
        />
      )}
    </div>
  );
}

MapTopicStrip.propTypes = {
  grid: PropTypes.shape({
    days: PropTypes.arrayOf(PropTypes.shape({
      date: PropTypes.string, dow: PropTypes.string, dayNum: PropTypes.string, today: PropTypes.bool,
    })).isRequired,
    columns: PropTypes.arrayOf(PropTypes.shape({
      index: PropTypes.number,
      date: PropTypes.string,
      eventType: PropTypes.string,
      row: PropTypes.object,
      interactive: PropTypes.bool,
      current: PropTypes.bool,
    })).isRequired,
    currentColumn: PropTypes.number.isRequired,
    /** The columns the "you are here" shade covers: one, or both of a day's for the High-water row. */
    currentSpan: PropTypes.shape({ start: PropTypes.number, end: PropTypes.number }),
    /** The daylight High-water ticks (`fourDayGrid`): only those whose bounds were served. */
    hwTicks: PropTypes.arrayOf(PropTypes.shape({
      date: PropTypes.string,
      day: PropTypes.number,
      percent: PropTypes.number,
      time: PropTypes.string,
      dow: PropTypes.string,
      row: PropTypes.object,
      current: PropTypes.bool,
    })),
    rows: PropTypes.arrayOf(PropTypes.shape({
      type: PropTypes.string,
      glyph: PropTypes.string,
      colour: PropTypes.string,
      bigSeas: PropTypes.bool,
      on: PropTypes.arrayOf(PropTypes.bool),
      bars: PropTypes.arrayOf(PropTypes.shape({ start: PropTypes.number, end: PropTypes.number })),
      /** Tide-at-the-light marks (Pro and Admin): a served HW or LW on the light, by column. */
      marks: PropTypes.arrayOf(PropTypes.shape({
        column: PropTypes.number,
        align: PropTypes.oneOf(['HW', 'LW']),
        spoken: PropTypes.string,
      })),
      /** The biggest day ON THE STRIP (served `tideRun.peak`) and its range, for the label's second line. */
      sub: PropTypes.shape({ dow: PropTypes.string, range: PropTypes.string }),
    })).isRequired,
    /** Whether the window on the map is a solar one (a night row rings no mark and draws no detail line). */
    currentSolar: PropTypes.bool,
    /** The full-width line for the window on the map, when a tide-at-the-light row covers it. */
    tideDetail: PropTypes.shape({
      type: PropTypes.string,
      sunWord: PropTypes.string,
      eventTime: PropTypes.string,
      align: PropTypes.string,
      kindWord: PropTypes.string,
      time: PropTypes.string,
      gap: PropTypes.string,
      height: PropTypes.string,
      station: PropTypes.string,
    }),
  }).isRequired,
  selectedType: PropTypes.string,
  currentTypes: PropTypes.arrayOf(PropTypes.string).isRequired,
  open: PropTypes.bool,
  onOpenChange: PropTypes.func,
  onJumpToDay: PropTypes.func,
  held: PropTypes.bool,
  heldReason: PropTypes.string,
  onOpenHeld: PropTypes.func,
  onCloseYielded: PropTypes.func,
  onToggleType: PropTypes.func.isRequired,
  onPick: PropTypes.func.isRequired,
  onSelectHw: PropTypes.func,
  onHeightChange: PropTypes.func,
  fallbackFocus: PropTypes.func,
  openByDefault: PropTypes.bool,
  variant: PropTypes.oneOf(['panel', 'sheet']),
  lockedTopicTypes: PropTypes.arrayOf(PropTypes.string),
  upsellOpen: PropTypes.bool,
  upsellId: PropTypes.string,
  doorPopup: PropTypes.bool,
  doorDisabled: PropTypes.bool,
};
