import { useId } from 'react';
import PropTypes from 'prop-types';
import {
  blockKey, creditLaneKey, desktopPlacement, layoutBlocks,
} from './windowGlanceLanesModel.js';
import { TopicLane, WarningLane, WatchedLane } from './WindowGlanceLanesParts.jsx';
import Chevron from './shared/Chevron.jsx';
import { blockLabel } from '../utils/dayBlockLabel.js';

/** Every lane is tappable unless the strip says otherwise. */
const ALWAYS = () => true;

/** No watched lanes: the default, so a strip with none costs no allocation per render. */
const NO_WATCHED = [];

/** No warning lanes under the cards. */
const NO_WARNINGS = [];

/** No block opened yet. */
const NONE_OPEN = new Set();

/** A day block's "+N more" button, or "Show fewer" once open; the hidden tail says which day it is about. */
function MoreButton({
  item, block, today, listId, style, toEnd = false, onToggle,
}) {
  return (
    <button
      type="button"
      className="wf-btn wf-btn--quiet wf-lanemore-btn"
      style={style}
      data-testid="wf-lane-more"
      data-date={item.date}
      data-block={block}
      data-to-end={toEnd ? 'true' : undefined}
      aria-expanded={item.open}
      aria-controls={listId}
      onClick={() => onToggle?.(blockKey(item.date, block))}
    >
      <span>{item.open ? 'Show fewer' : `+${item.hidden} more`}</span>
      <span className="sr-only">{`, ${blockLabel(item.date, today, block)}`}</span>
      <Chevron open={item.open} />
    </button>
  );
}

MoreButton.propTypes = {
  item: PropTypes.shape({
    date: PropTypes.string.isRequired,
    col: PropTypes.number.isRequired,
    hidden: PropTypes.number.isRequired,
    open: PropTypes.bool.isRequired,
  }).isRequired,
  block: PropTypes.oneOf(['day', 'night']).isRequired,
  today: PropTypes.string,
  listId: PropTypes.string.isRequired,
  style: PropTypes.object,
  /** The desktop button runs from its row to the end of the grid, so it grows no row. */
  toEnd: PropTypes.bool,
  onToggle: PropTypes.func,
};

/** One row of a block's list: a warning (with the group's credit on its last one), a watched date or a topic. */
function BlockLane({
  lane, phone, date = null, rowProps, creditKey, itemRole,
}) {
  if (lane.warn) {
    return (
      <WarningLane
        lane={lane}
        phone={phone}
        date={date}
        onTap={rowProps.onWarningTap}
        footer={lane.key === creditKey ? rowProps.warningFooter : null}
      />
    );
  }
  if (lane.mine) return <WatchedLane lane={lane} phone={phone} onTap={rowProps.onWatchedTap} />;
  return <TopicLane lane={lane} date={date} canTap={rowProps.canTap} onTap={rowProps.onTap} itemRole={itemRole} />;
}

BlockLane.propTypes = {
  lane: PropTypes.object.isRequired,
  phone: PropTypes.bool.isRequired,
  date: PropTypes.string,
  rowProps: PropTypes.object.isRequired,
  creditKey: PropTypes.string,
  itemRole: PropTypes.oneOf(['listitem']),
};

/** The warning lane that carries the source credit, or null where the credit is not to be drawn. */
function creditOf(lanes, rowProps) {
  return rowProps.warningFooter?.showAttribution ? creditLaneKey(lanes.filter((lane) => lane.warn)) : null;
}

/** A phone day's share of one block: its label, its named list and its "+N more" buttons, in its cell. */
function PhoneBlock({ block, listId, date, today, rowProps }) {
  const { lanes, labels, more } = block;
  const labelId = `${listId}-label`;
  const creditKey = creditOf(lanes, rowProps);
  return (
    <>
      {labels.map((label) => (
        <p key={label.date} id={labelId} className="wf-lanelabel" data-testid="wf-lane-label">
          {blockLabel(label.date, today, block.block)}
        </p>
      ))}
      <ul id={listId} className="wf-lanes" data-block={block.block} aria-labelledby={labelId}>
        {lanes.map((lane) => (
          <BlockLane key={lane.key} lane={lane} phone date={date} rowProps={rowProps} creditKey={creditKey} />
        ))}
      </ul>
      {more.map((item) => (
        <MoreButton
          key={item.date}
          item={item}
          block={block.block}
          today={today}
          listId={listId}
          onToggle={rowProps.onToggle}
        />
      ))}
    </>
  );
}

const blockShape = PropTypes.shape({
  block: PropTypes.string.isRequired,
  lanes: PropTypes.array.isRequired,
  labels: PropTypes.array.isRequired,
  more: PropTypes.array.isRequired,
});

const rowPropsShape = PropTypes.shape({
  onTap: PropTypes.func.isRequired,
  canTap: PropTypes.func.isRequired,
  onWatchedTap: PropTypes.func,
  onToggle: PropTypes.func,
  onWarningTap: PropTypes.func,
  warningFooter: PropTypes.shape({
    showAttribution: PropTypes.bool.isRequired,
    stale: PropTypes.bool.isRequired,
    attribution: PropTypes.string.isRequired,
    href: PropTypes.string.isRequired,
  }),
});

PhoneBlock.propTypes = {
  block: blockShape.isRequired,
  listId: PropTypes.string.isRequired,
  date: PropTypes.string.isRequired,
  today: PropTypes.string,
  rowProps: rowPropsShape.isRequired,
};

/** A night stack: one column, or the columns a night run joins, with its labels, lanes and buttons under them. */
function NightStack({ stack, listId, today, rowProps }) {
  return (
    <div
      role="none"
      className="wf-nightstack"
      data-testid="wf-night-stack"
      data-top={stack.row === 1 && !stack.underMore ? 'true' : undefined}
      data-under-more={stack.underMore ? 'true' : undefined}
      style={{ '--ls': stack.start, '--sc': stack.span, '--lr': stack.row }}
    >
      {stack.labels.map((label) => (
        <div key={label.date} className="wf-lanelabel" data-testid="wf-lane-label" style={{ '--ls': label.col }}>
          {blockLabel(label.date, today, 'night')}
        </div>
      ))}
      <ul role="none" className="wf-lanes">
        {stack.lanes.map((lane) => (
          <BlockLane key={lane.key} lane={lane} phone={false} rowProps={rowProps} itemRole="listitem" />
        ))}
      </ul>
      {stack.more.map((item) => (
        <div key={item.date} role="listitem" className="wf-lanemore-item" style={{ '--ls': item.col, '--lr': item.row }}>
          <MoreButton item={item} block="night" today={today} listId={listId} onToggle={rowProps.onToggle} />
        </div>
      ))}
    </div>
  );
}

NightStack.propTypes = {
  stack: PropTypes.shape({
    start: PropTypes.number.isRequired,
    span: PropTypes.number.isRequired,
    row: PropTypes.number.isRequired,
    underMore: PropTypes.bool.isRequired,
    labels: PropTypes.array.isRequired,
    lanes: PropTypes.array.isRequired,
    more: PropTypes.array.isRequired,
  }).isRequired,
  listId: PropTypes.string.isRequired,
  today: PropTypes.string,
  rowProps: rowPropsShape.isRequired,
};

/** The day block's part of the desktop grid: its labels, its named list and its buttons, placed on their rows. */
function DayItems({ day, listId, today, rowProps }) {
  const creditKey = creditOf(day.lanes, rowProps);
  return (
    <>
      {day.labels.map((label) => (
        <p key={label.date} className="wf-lanelabel" data-testid="wf-lane-label" style={{ '--ls': label.col }}>
          {blockLabel(label.date, today, 'day')}
        </p>
      ))}
      <ul id={listId} className="wf-lanes" data-testid="wf-glance-lanes" data-block="day" aria-label="Also this week">
        {day.lanes.map((lane) => (
          <BlockLane key={lane.key} lane={lane} phone={false} rowProps={rowProps} creditKey={creditKey} />
        ))}
      </ul>
      {day.more.map((item) => (
        <MoreButton
          key={item.date}
          item={item}
          block="day"
          today={today}
          listId={listId}
          style={{ '--ls': item.col, '--lr': item.row }}
          toEnd={item.toEnd}
          onToggle={rowProps.onToggle}
        />
      ))}
    </>
  );
}

DayItems.propTypes = {
  day: PropTypes.shape({
    labels: PropTypes.array.isRequired,
    lanes: PropTypes.array.isRequired,
    more: PropTypes.array.isRequired,
  }).isRequired,
  listId: PropTypes.string.isRequired,
  today: PropTypes.string,
  rowProps: rowPropsShape.isRequired,
};

/**
 * The desktop's and tablet's one grid on the matrix's columns. {@code desktopPlacement} puts the day block on rows and
 * each night in a stack under its own day; the two lists are {@code display: contents}, so both lay out here.
 */
function LaneGrid({ blocks, baseId, today, rowProps }) {
  const warnings = blocks[0].lanes.filter((lane) => lane.warn);
  const { rows, day, stacks } = desktopPlacement(blocks, creditOf(warnings, rowProps));
  const nightId = `${baseId}-night`;
  return (
    <div className="wf-lanegrid" data-testid="wf-lane-grid" style={{ '--lrows': rows }}>
      {day && <DayItems day={day} listId={`${baseId}-day`} today={today} rowProps={rowProps} />}
      {stacks.length > 0 && (
        <div id={nightId} role="list" aria-label="At night" data-testid="wf-night-lanes" data-block="night">
          {stacks.map((stack) => (
            <NightStack key={stack.start} stack={stack} listId={nightId} today={today} rowProps={rowProps} />
          ))}
        </div>
      )}
    </div>
  );
}

LaneGrid.propTypes = {
  blocks: PropTypes.arrayOf(blockShape).isRequired,
  baseId: PropTypes.string.isRequired,
  today: PropTypes.string,
  rowProps: rowPropsShape.isRequired,
};

/**
 * The This week day lanes (days-ahead-lanes-plan.md; design handoff "This week as
 * lanes") — one compact row per RUN of a topic, placed under its day and spanning the columns it covers, AFTER that
 * day's sunrise and sunset cards. It replaced the stacked per-day pills (glance-topic-strip-plan.md) and keeps their
 * accessible-name construction and tap routes. Of the Met Office warnings only the Yellow ones are here, as the first
 * lines of their day's block (yellow-warnings-below-cards-plan.md); {@code WindowWarningLanes} draws the rest before
 * the cards.
 *
 * <p><b>Two blocks</b>: the day's ("Also tomorrow": Yellow warnings, the reader's watched dates, then the topics)
 * and the night's ("Tomorrow night": aurora, noctilucent cloud and the rest the server marks {@code night}). A day
 * shows at most three topics, a night two, with "+N more" opening the rest in place. A label is drawn only over a day that has a lane in
 * that block; a day with neither draws nothing. A day with only a Yellow warning still draws its label. On the desktop a
 * night sits under its own day's last lane (or its "+N more"), not under the longest day.
 *
 * <p><b>Presentation only.</b> The lanes arrive built ({@code buildGlanceLanes} in {@code fourDayTiles.js});
 * {@code layoutBlocks} splits, caps and places them; nothing here derives a fact. With no lanes it renders nothing. The
 * phone has no day columns, so it passes a {@code date} and gets that day's cell; the desktop gets one grid.
 *
 * <p><b>Each lane</b> is an {@code <li>} holding a {@code <button>} (the whole lane is the target). Its accessible
 * name is built from its CONTENT, with no {@code aria-label} (WCAG 2.5.3 "label in name": the name starts with the
 * visible name): the visible name, a separator, the visible detail (printed whole, never truncated), then
 * {@code sr-only} text carrying what the swatch, the PEAK tag and the dotted / faded edges show only visually.
 * The swatch and the PEAK tag are {@code aria-hidden}.
 *
 * <p><b>What a tap does</b>, first match wins: a lane with a {@code nightDoor} (aurora, meteors, dark sky) opens the
 * Map's Night on that date; a lane with a {@code mapDoor} (a weather topic, for a date the reader
 * holds a forecast for) calls {@code onShowOnMap({kind:'event', date, eventType, topicType})}; otherwise
 * {@code onOpenLaneOnMap(target, type)} when a window card exists for it; else nothing. A lane's {@code jump} no
 * longer goes anywhere (its entry also has its own row in Further ahead, but a lane does not open it), so
 * {@code canTap} (the strip's route test) is what tells a lane with a route, drawn as a button, from one without,
 * drawn as text. The destination in the lane's name says which.
 *
 * <p>The phone rules live in {@code @media (max-width: 639px)} only.
 *
 * <h2>The separator rule — moved here with the block it was recorded in</h2>
 *
 * <p>The rule below was first recorded in {@code WindowFirstComingUpHandoff}, then lived in
 * {@code WindowComingUpFourDays} and then in {@code WindowGlanceDayTopics}; it is cited from several other
 * files, which now point here. A lane's sibling spans are separated by a literal {@code {' '}} text node,
 * defensively and (as measured below) inertly in a browser: a lane is a flex row, so its children are
 * blockified. jsdom has no layout, so the text node is what keeps the phrases apart in this suite's role queries.
 *
 * <h2>The rule — every separator in this codebase follows it, and the other comments point here</h2>
 *
 * <p>Measured 2026-09-11, then again 2026-09-14 with a rebuilt harness: every separator in the DOMs
 * the test suite renders (4,167 across 921 distinct DOMs, captured at the end of each test and after
 * every `fireEvent`) was removed one at a time against the production-built stylesheet, at widths
 * chosen from its own breakpoints, with positive and negative controls in every run. Names were read
 * two ways: by Playwright's accessible-name algorithm over each of Chromium's, WebKit's and
 * Firefox's own layout and computed styles, and by Chromium's NATIVE accessibility tree — which
 * agreed with Playwright on every one of the 4,167. (The 2026-09-11 figures were Playwright's
 * algorithm alone, and that pass could not isolate a separator followed directly by text; the
 * rebuilt one can, and it confirmed the rule's prediction for the retired map breadcrumb's window label.) Not
 * measured: separators only in states the capture never saw — it snapshots each test's end and
 * every `fireEvent`, not every render. Native readings exist for Chromium alone. Those runs
 * removed separators and read names, so they bear on the first two items below — except the
 * browse-mode clause, which no run read — and on the fifth, through the space that sits inside
 * the since-deleted {@code SlotLocationName}'s icon span; the third and fourth rest on earlier targeted probes.
 *
 * <ul>
 *   <li>A separator matters <b>only between plain {@code display: inline} content</b> — inline
 *       elements or text runs, side by side in one inline formatting context. There it changes the
 *       accessible name, or the text read aloud in browse mode where the element has no name.
 *   <li>Next to a box that is not plain inline the engine inserts the space itself: a block, a flex
 *       or grid item (text runs inside a flex parent included), an atomic inline
 *       ({@code inline-block}, {@code inline-flex}, {@code inline-grid}), or an absolutely
 *       positioned element — which is what {@code sr-only} is. ({@code display: none} generates
 *       no box at all and was not measured.)
 *   <li>One further shape does glue: text, then an {@code aria-hidden} element, then text, inside
 *       a block parent — the hidden element drops out and the two runs join.
 *   <li>CSS generated content <b>is</b> in the name — a {@code ::before} glyph reads, and a
 *       bare-space {@code content: " "} separates words. A flex {@code gap} is not.
 *   <li>Browsers do <b>not</b> trim whitespace inside an element's own contribution:
 *       {@code <span>Plan </span><span>Map</span>} reads "Plan Map". The polyfill does (its
 *       accumulated text is trimmed per element), so a space INSIDE a span is lost to this suite's
 *       role queries — which is the only reason separators here are bare sibling text nodes.
 * </ul>
 *
 * <p><b>Why the test suite disagrees.</b> {@code dom-accessibility-api} applies that same rule — it
 * adds a space for any child whose computed {@code display} is not {@code inline} — but it reads
 * that {@code display} from jsdom, which has <b>no layout engine</b>. jsdom's computed
 * {@code display} is only what a stylesheet declares on the element itself: it never blockifies a
 * flex or grid item, nor an absolutely positioned element, so a span inside a flex container still
 * computes {@code inline} there even with the stylesheet loaded (measured). In this suite no
 * stylesheet loads at all ({@code css: false}), so every span reads as inline. A test asserting a
 * spaced name is therefore a real guard on the separators being present — not a claim about what
 * a browser announces.
 *
 * <p>(This paragraph has been wrong twice. It once said the polyfill glues any adjacent elements
 * regardless of layout — it follows {@code display}. It then said the missing stylesheet was the
 * whole difference — it is not: loading one would not blockify a single flex item.)
 *
 * <p>Keep the text nodes anyway: they cost nothing, they state the intent in the DOM, they are what
 * jsdom's reading needs, and they become load-bearing the moment a container stops being flex.
 *
 * @param {object}   props
 * @param {Array}    props.lanes   the lanes from `buildGlanceLanes` (decorated), uncapped, in served order
 * @param {Array<string>} props.columns the matrix's dates in order (the desktop's grid columns)
 * @param {?string}  [props.date]  the phone's day, `YYYY-MM-DD`: render that day's cell instead of the whole grid
 * @param {?string}  [props.today] the UK civil today, for the labels
 * @param {Set<string>} [props.openKeys] the `date:block` keys the reader has opened; the shell owns it
 * @param {function} [props.onToggle] called with a `date:block` key when a "+N more" button is pressed
 * @param {function} props.onTap   called with the pressed lane and its element; the strip owns the routes
 * @param {function} [props.canTap] `(lane, cellDate)` truthy when the lane has a route (the strip's answer is the route's
 *                   name, and the cell's own day on a phone, so a decorated cell names what it really opens); a lane without one is plain text, never
 *                   a button that opens nothing. Absent: every lane is a button
 * @param {Array}    [props.watchedLanes] the reader's watched dates that reached the forecast and that no topic lane
 *                   already carries (screen-spec.md D2), each with its own {@code startCol}, {@code endCol}; drawn in
 *                   the day block, in their own date column, wrapping to two lines there. A topic lane that carries
 *                   the watched entry is not here: it is decorated instead (its {@code watched} field) and never
 *                   removed (the two-question rule)
 * @param {function} [props.onWatchedTap] {@code (lane, element)} a watched lane was pressed; the strip opens the map
 * @param {Array}    [props.warningLanes] the Yellow warning lanes, never capped or hidden
 * @param {?object}  [props.warningFooter] their source line's facts, used only for the credit beside the last one
 * @param {function} [props.onWarningTap] called with the pressed warning lane
 */
export default function WindowGlanceLanes({
  lanes, columns, date = null, today = null, openKeys = NONE_OPEN, onToggle = null, onTap, canTap = ALWAYS,
  watchedLanes = NO_WATCHED, onWatchedTap = null, warningLanes = NO_WARNINGS, warningFooter = null,
  onWarningTap = null,
}) {
  const phone = date !== null;
  const baseId = useId();
  const blocks = layoutBlocks({
    lanes, watched: watchedLanes, warnings: warningLanes, columns: phone ? [date] : columns, openKeys, phone,
  });
  if (blocks.length === 0) return null;
  const rowProps = {
    onTap, canTap, onWatchedTap, onToggle, onWarningTap, warningFooter,
  };
  if (!phone) return <LaneGrid blocks={blocks} baseId={baseId} today={today} rowProps={rowProps} />;
  return (
    <div className="wf-lanecell" data-testid="wf-glance-lanes-day">
      {blocks.map((block) => (
        <PhoneBlock
          key={block.block}
          block={block}
          listId={`${baseId}-${block.block}`}
          date={date}
          today={today}
          rowProps={rowProps}
        />
      ))}
    </div>
  );
}

const laneShape = PropTypes.shape({
  key: PropTypes.string.isRequired,
  type: PropTypes.string.isRequired,
  name: PropTypes.string.isRequired,
  colour: PropTypes.string.isRequired,
  startCol: PropTypes.number.isRequired,
  endCol: PropTypes.number.isRequired,
  detail: PropTypes.string,
  note: PropTypes.string,
  nightDoor: PropTypes.shape({ date: PropTypes.string.isRequired, layer: PropTypes.string.isRequired }),
  detailDate: PropTypes.string,
  peak: PropTypes.string,
  startsBefore: PropTypes.bool.isRequired,
  endsAfter: PropTypes.bool.isRequired,
  dates: PropTypes.arrayOf(PropTypes.string).isRequired,
  jump: PropTypes.shape({ entryId: PropTypes.string.isRequired }),
  mapDoor: PropTypes.shape({ date: PropTypes.string.isRequired, eventType: PropTypes.string.isRequired }),
  target: PropTypes.string,
  watched: PropTypes.shape({ date: PropTypes.string, plan: PropTypes.object }),
});

WindowGlanceLanes.propTypes = {
  lanes: PropTypes.arrayOf(laneShape).isRequired,
  columns: PropTypes.arrayOf(PropTypes.string).isRequired,
  date: PropTypes.string,
  today: PropTypes.string,
  openKeys: PropTypes.instanceOf(Set),
  onToggle: PropTypes.func,
  onTap: PropTypes.func.isRequired,
  canTap: PropTypes.func,
  watchedLanes: PropTypes.arrayOf(PropTypes.object),
  onWatchedTap: PropTypes.func,
  warningLanes: PropTypes.arrayOf(PropTypes.object),
  warningFooter: PropTypes.object,
  onWarningTap: PropTypes.func,
};
