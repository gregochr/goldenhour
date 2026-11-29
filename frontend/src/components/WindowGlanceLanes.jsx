import PropTypes from 'prop-types';
import {
  compareWarnings, levelClasses, warningLabel,
} from '../utils/warnings.js';
import { WarningFooter } from './WarningChip.jsx';
import BookmarkMark from './shared/BookmarkMark.jsx';
import StarFigure from './shared/StarFigure.jsx';
import { WATCH_NO_WINDOW_LINE } from '../utils/watchedDates.js';

/** Every lane is tappable unless the strip says otherwise. */
const ALWAYS = () => true;

/** No watched lanes: the default, so a strip with none costs no allocation per render. */
const NO_WATCHED = [];

/** `Friday` — long weekday for a spoken form, noon UTC so no zone moves the date. */
function longWeekday(dateStr) {
  return new Date(`${dateStr}T12:00:00Z`)
    .toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
}

/**
 * Where the tap goes, in words — the routes of {@code tapTopic} in {@code WindowFirstHeatStrip}, first match wins: the
 * Map door, else the strip's own window, else nowhere (null: the lane is plain text and its name says no destination).
 * The route and its wording read the same lane fields, so what a reader is told and what a press does cannot disagree.
 * Nothing says "Coming up" any more: a lane's almanac entry is shown here and not listed in Further ahead
 * (one-screen-plan.md D5), so there is nowhere further to go.
 */
function destination(lane, route = null) {
  if (route === 'watched') {
    // The decorated cell opens its watched plan's window, at the best place when there is one.
    const { plan, date } = lane.watched;
    const where = plan?.best ? ` at ${plan.best.name}` : '';
    return `opens the map on ${longWeekday(date)} ${plan?.event.split(' ')[0]}${where}`;
  }
  if (lane.mapDoor) {
    return `opens the Map that ${lane.mapDoor.eventType === 'SUNSET' ? 'evening' : 'morning'}`;
  }
  if (lane.target) return 'opens that window on the map';
  return null;
}

/**
 * The `sr-only` tail of a lane's name, opening with ", " so it reads on from the visible detail and joined with
 * ", ": the peak day, the day the detail describes (only when the lane spans more than one), the span, the edges
 * (the dotted and faded borders are otherwise the only signal, WCAG 1.3.1) and the destination.
 *
 * <p>Desktop ({@code date} null) speaks the whole lane: "Sunday to Tuesday, began earlier, continues after
 * Tuesday". The phone's per-day copy speaks relative to its own day: "Monday, continues from Sunday, continues to
 * Tuesday".
 */
function spokenTail(lane, date, route = null, watching = false) {
  const first = lane.dates[0];
  const last = lane.dates[lane.dates.length - 1];
  const multi = lane.dates.length > 1;
  const parts = [];
  if (lane.peak) parts.push(`peak ${longWeekday(lane.peak)}`);
  if (lane.detail && multi) parts.push(`on ${longWeekday(lane.detailDate)}`);
  if (date === null) {
    parts.push(multi ? `${longWeekday(first)} to ${longWeekday(last)}` : longWeekday(first));
    if (lane.startsBefore) parts.push('began earlier');
    if (lane.endsAfter) parts.push(`continues after ${longWeekday(last)}`);
  } else {
    parts.push(longWeekday(date));
    if (date !== first) parts.push(`continues from ${longWeekday(first)}`);
    else if (lane.startsBefore) parts.push('began earlier');
    if (date !== last) parts.push(`continues to ${longWeekday(last)}`);
    else if (lane.endsAfter) parts.push(`continues after ${longWeekday(last)}`);
  }
  if (watching) parts.push('watching');
  const where = destination(lane, route);
  if (where) parts.push(where);
  return `, ${parts.join(', ')}`;
}

/**
 * The This week day lanes (days-ahead-lanes-plan.md; design handoff "This week as
 * lanes") — one compact row per RUN of a topic, placed under its day and spanning the columns it covers. It
 * replaced the stacked per-day pills (glance-topic-strip-plan.md) and keeps their accessible-name construction
 * and tap routes.
 *
 * <p><b>Presentation only.</b> The lanes arrive built ({@code buildGlanceLanes} in {@code fourDayTiles.js}, with
 * their grid row already assigned); nothing here derives a fact. Desktop and tablet draw one {@code <ul
 * class="wf-lanes">} whose items place themselves on the matrix's columns and the lane's row, inline
 * ({@code grid-column} / {@code grid-row}; never through the {@code --c} selector list, because on a lane
 * {@code --c} is the colour). With no lanes it renders nothing. The phone has no day columns, so it passes a
 * {@code date} and gets that day's cell: the lanes covering the day, as single-column rows; a day with none
 * renders nothing.
 *
 * <p><b>Each lane</b> is an {@code <li>} holding a {@code <button>} (the whole lane is the target). Its accessible
 * name is built from its CONTENT, with no {@code aria-label} (WCAG 2.5.3 "label in name": the name starts with the
 * visible name): the visible name, a separator, the visible detail (printed whole, never truncated), then
 * {@code sr-only} text carrying what the swatch, the PEAK tag and the dotted / faded edges show only visually.
 * The swatch and the PEAK tag are {@code aria-hidden}.
 *
 * <p><b>What a tap does</b>, first match wins: a lane with a {@code mapDoor} (a weather topic, for a date the reader
 * holds a forecast for) calls {@code onShowOnMap({kind:'event', date, eventType, topicType})}; otherwise
 * {@code onOpenLaneOnMap(target, type)} when a window card exists for it; else nothing. A lane's {@code jump} no
 * longer goes anywhere: the entry it names is drawn as this lane and not listed in Further ahead (D5), so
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
 * @param {Array}    props.lanes   the lanes from `buildGlanceLanes`, in DOM order
 * @param {?string}  [props.date]  the phone's day, `YYYY-MM-DD`: render that day's cell instead of the whole grid
 * @param {function} props.onTap   called with the pressed lane and its element; the strip owns the routes
 * @param {function} [props.canTap] `(lane, cellDate)` truthy when the lane has a route (the strip's answer is the route's
 *                   name, and the cell's own day on a phone, so a decorated cell names what it really opens); a lane without one is plain text, never
 *                   a button that opens nothing. Absent: every lane is a button
 * @param {Array}    [props.warningLanes] Met Office warning lanes from {@code buildWarningLanes}, each with a
 *                   {@code tappable} flag the strip decided; drawn FIRST in the stack (weather-warnings-plan.md W3)
 * @param {function} [props.onWarningTap] called with the pressed warning lane (opens its first window's popup)
 * @param {?object}  [props.warningFooter] the source line under the warning lanes ({@code showAttribution},
 *                   {@code stale}, {@code lastCheckedAt}, {@code attribution}, {@code href}); null draws none
 * @param {Array}    [props.watchedLanes] the reader's watched dates that reached the forecast and that no topic lane
 *                   already carries (screen-spec.md D2), each with its own {@code startCol}, {@code endCol} and
 *                   {@code row}; drawn AFTER the warnings and BEFORE the topic lanes, in their own date column,
 *                   wrapping to two lines there. A topic lane that carries the watched entry is not here: it is
 *                   decorated instead (its {@code watched} field) and never removed (the two-question rule)
 * @param {function} [props.onWatchedTap] {@code (lane, element)} a watched lane was pressed; the strip opens the map
 */
export default function WindowGlanceLanes({
  lanes, date = null, onTap, canTap = ALWAYS, warningLanes = [], onWarningTap = null, warningFooter = null,
  watchedLanes = NO_WATCHED, onWatchedTap = null,
}) {
  const phone = date !== null;
  const shown = phone ? lanes.filter((lane) => lane.dates.includes(date)) : lanes;
  // A phone day's lanes read most severe first (the style guide's order), whatever grid row the desktop gave them.
  const shownWarnings = phone
    ? warningLanes.filter((lane) => lane.dates.includes(date))
      .sort((a, b) => compareWarnings(a.warning, b.warning))
    : warningLanes;
  const footer = warningFooter && (warningFooter.showAttribution || warningFooter.stale) ? warningFooter : null;
  const shownWatched = phone ? watchedLanes.filter((lane) => lane.date === date) : watchedLanes;
  if (shown.length === 0 && shownWarnings.length === 0 && shownWatched.length === 0 && footer === null) return null;
  // The warning lanes take the top rows, then their source line, then the watched lanes, and the topic lanes follow
  // (their model rows start at 1).
  const warningRows = shownWarnings.reduce((max, lane) => Math.max(max, lane.row), 0);
  const watchedRows = shownWatched.reduce((max, lane) => Math.max(max, lane.row), 0);
  const watchedOffset = warningRows + (footer ? 1 : 0);
  const rowOffset = watchedOffset + watchedRows;
  // The source line sits in the warnings' own columns; a stale-only footer (no warning shown) keeps the full width.
  const footerStart = shownWarnings.length > 0 ? Math.min(...shownWarnings.map((lane) => lane.startCol)) : 1;
  const footerEnd = shownWarnings.length > 0 ? Math.max(...shownWarnings.map((lane) => lane.endCol)) + 1 : -1;
  const list = (
    <ul className="wf-lanes" data-testid={phone ? undefined : 'wf-glance-lanes'}>
      {shownWarnings.map((lane) => (
        <WarningLane
          key={lane.key}
          lane={lane}
          phone={phone}
          date={date}
          onTap={onWarningTap}
        />
      ))}
      {footer && (
        <li
          className="wf-lane-item wf-warnfoot"
          data-testid="wf-warning-lane-footer"
          style={phone ? undefined : { '--ls': footerStart, '--le': footerEnd, '--lr': warningRows + 1 }}
        >
          <WarningFooter
            showAttribution={footer.showAttribution}
            stale={footer.stale}
            lastCheckedAt={footer.lastCheckedAt}
            attribution={footer.attribution}
            href={footer.href}
          />
        </li>
      )}
      {shownWatched.map((lane) => (
        <WatchedLane
          key={lane.key}
          lane={lane}
          phone={phone}
          row={lane.row + watchedOffset}
          onTap={onWatchedTap}
        />
      ))}
      {shown.map((lane) => {
        const first = lane.dates[0];
        const last = lane.dates[lane.dates.length - 1];
        const startsBefore = phone ? (date !== first || lane.startsBefore) : lane.startsBefore;
        const endsAfter = phone ? (date === last && lane.endsAfter) : lane.endsAfter;
        // A lane with no route is text, not a control that opens nothing (D5). The same class draws both.
        const route = canTap(lane, phone ? date : null);
        const tappable = Boolean(route);
        const Tag = tappable ? 'button' : 'div';
        // A topic lane that carries a watched entry wears its mark and plan (never replaced: the two-question rule).
        const decorated = Boolean(lane.watched) && (!phone || lane.watched.date == null || lane.watched.date === date);
        // The plan clause only when a plan was found; a multi-day lane on the desktop names the plan's day in it.
        const watchedPlan = decorated ? lane.watched.plan : null;
        return (
          <li
            key={lane.key}
            className="wf-lane-item"
            style={phone ? undefined : { '--ls': lane.startCol, '--le': lane.endCol + 1, '--lr': lane.row + rowOffset }}
          >
            <Tag
              type={tappable ? 'button' : undefined}
              className="wf-lane"
              style={{ '--c': lane.colour }}
              data-topic={lane.type}
              data-span={lane.dates.length > 1 ? 'multi' : undefined}
              data-starts-before={startsBefore ? 'true' : undefined}
              data-ends-after={endsAfter ? 'true' : undefined}
              data-testid="wf-glance-lane"
              data-watched={decorated ? 'true' : undefined}
              onClick={tappable ? (event) => onTap(lane, event.currentTarget, phone ? date : null) : undefined}
            >
              <span className="wf-lane-sw" aria-hidden="true" />
              {decorated && <BookmarkMark className="wf-wt-mark" />}
              <span className="wf-lane-name">{lane.name}</span>
              {lane.peak && (!phone || lane.peak === date) && (
                <span className="wf-lane-peak" aria-hidden="true">PEAK</span>
              )}
              {lane.detail && (
                <>
                  {' '}
                  <span className="wf-lane-val">{lane.detail}</span>
                </>
              )}
              {watchedPlan && (
                <>
                  {' '}
                  <span className="wf-lane-val wf-wt-plan" data-testid="wf-watched-plan">
                    <WatchedPlan plan={watchedPlan} arrow={tappable} showDay={!phone && lane.dates.length > 1} />
                  </span>
                </>
              )}
              <span className="sr-only">{spokenTail(lane, phone ? date : null, decorated && route === 'watched' ? route : null, decorated)}</span>
            </Tag>
          </li>
        );
      })}
    </ul>
  );
  return phone ? <div className="wf-lanecell" data-testid="wf-glance-lanes-day">{list}</div> : list;
}

/**
 * A watched date's plan clause: {@code sunrise 07:54 · best Crimdon Beach 4★ · tide on the light →}. The stars are
 * spoken as words and the arrow is decoration. A plan-less (meteor) date reads {@code clear-sky check on the night}.
 */
function WatchedPlan({ plan, arrow = true, showDay = false }) {
  if (!plan) return <>{WATCH_NO_WINDOW_LINE}</>;
  return (
    <>
      {showDay && plan.dow ? `${plan.dow} ` : ''}
      {plan.event}
      {plan.best && (
        <>
          <span aria-hidden="true"> · </span>
          <span className="sr-only">,</span>
          {' '}
          {`best ${plan.best.name} `}
          <StarFigure n={plan.best.rating} />
        </>
      )}
      {plan.tideOnLight && (
        <>
          <span aria-hidden="true"> · </span>
          <span className="sr-only">,</span>
          {' '}
          tide on the light
        </>
      )}
      {arrow && <span aria-hidden="true">{' ›'}</span>}
    </>
  );
}

WatchedPlan.propTypes = {
  arrow: PropTypes.bool,
  showDay: PropTypes.bool,
  plan: PropTypes.shape({
    dow: PropTypes.string,
    event: PropTypes.string.isRequired,
    best: PropTypes.shape({ name: PropTypes.string.isRequired, rating: PropTypes.number.isRequired }),
    tideOnLight: PropTypes.bool,
  }),
};

/**
 * One watched-date lane (screen-spec.md D2): {@code [mark] King tide · 4.6 m} over its plan clause, in the lane's own
 * date column (wrapping to two lines there). A button that opens the map on its window and best place when the strip
 * can; a date with no window of its own (a meteor peak) is plain text, never a control that opens nothing.
 */
function WatchedLane({ lane, phone, row, onTap }) {
  const tappable = lane.tappable === true && typeof onTap === 'function';
  const Tag = tappable ? 'button' : 'div';
  return (
    <li
      className="wf-lane-item"
      data-testid="wf-watched-lane-item"
      style={phone ? undefined : { '--ls': lane.startCol, '--le': lane.endCol + 1, '--lr': row }}
    >
      <Tag
        type={tappable ? 'button' : undefined}
        className="wf-lane wf-wtlane"
        data-testid="wf-watched-lane"
        data-kind={lane.kind}
        onClick={tappable ? (event) => onTap(lane, event.currentTarget) : undefined}
      >
        <span className="wf-wtlane-name">
          <BookmarkMark className="wf-wt-mark" />
          <span className="wf-lane-name">{lane.name}</span>
        </span>
        {' '}
        <span className="wf-lane-val wf-wt-plan" data-testid="wf-watched-plan">
          <WatchedPlan plan={lane.plan} arrow={tappable} />
        </span>
        <span className="sr-only">
          {`, watching, ${longWeekday(lane.date)}${tappable ? ', opens that window on the map' : ''}`}
        </span>
      </Tag>
    </li>
  );
}

WatchedLane.propTypes = {
  lane: PropTypes.shape({
    key: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    kind: PropTypes.oneOf(['window', 'static']).isRequired,
    date: PropTypes.string.isRequired,
    startCol: PropTypes.number.isRequired,
    endCol: PropTypes.number.isRequired,
    plan: PropTypes.object,
    tappable: PropTypes.bool,
  }).isRequired,
  phone: PropTypes.bool.isRequired,
  row: PropTypes.number.isRequired,
  onTap: PropTypes.func,
};

/**
 * One Met Office warning lane: text in the official level colour (never an icon or a triangle), the level word always
 * printed, "Updated" for a re-issued warning. A button that opens the first window's popup when the strip can open
 * it, else plain text. Its name is built from its content, so the visible words are in it (WCAG 2.5.3).
 */
function WarningLane({ lane, phone, date, onTap }) {
  const { warning } = lane;
  const label = warningLabel(warning);
  if (label == null) return null;
  const classes = `wf-wlane ${levelClasses(warning.level)}`;
  const first = lane.dates[0];
  const last = lane.dates[lane.dates.length - 1];
  const span = phone
    ? longWeekday(date)
    : (lane.dates.length > 1 ? `${longWeekday(first)} to ${longWeekday(last)}` : longWeekday(first));
  const tappable = lane.tappable === true && typeof onTap === 'function';
  const inner = (
    <>
      <span>{label}</span>
      {warning.updated === true && (
        <>
          {' '}
          <span data-testid="wf-warning-lane-updated" className="wf-wlane-upd">Updated</span>
        </>
      )}
      <span className="sr-only">{`, ${span}${tappable ? ', opens that window on the map' : ''}`}</span>
    </>
  );
  return (
    <li
      className="wf-lane-item"
      data-testid="wf-warning-lane-item"
      style={phone ? undefined : { '--ls': lane.startCol, '--le': lane.endCol + 1, '--lr': lane.row }}
    >
      {tappable ? (
        <button
          type="button"
          className={classes}
          data-testid="wf-warning-lane"
          data-level={warning.level}
          onClick={() => onTap(lane)}
        >
          {inner}
        </button>
      ) : (
        <div className={classes} data-testid="wf-warning-lane" data-level={warning.level}>{inner}</div>
      )}
    </li>
  );
}

WarningLane.propTypes = {
  lane: PropTypes.shape({
    key: PropTypes.string.isRequired,
    warning: PropTypes.object.isRequired,
    startCol: PropTypes.number.isRequired,
    endCol: PropTypes.number.isRequired,
    row: PropTypes.number.isRequired,
    dates: PropTypes.arrayOf(PropTypes.string).isRequired,
    tappable: PropTypes.bool,
  }).isRequired,
  phone: PropTypes.bool.isRequired,
  date: PropTypes.string,
  onTap: PropTypes.func,
};

const laneShape = PropTypes.shape({
  key: PropTypes.string.isRequired,
  type: PropTypes.string.isRequired,
  name: PropTypes.string.isRequired,
  colour: PropTypes.string.isRequired,
  startCol: PropTypes.number.isRequired,
  endCol: PropTypes.number.isRequired,
  row: PropTypes.number.isRequired,
  detail: PropTypes.string,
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
  date: PropTypes.string,
  onTap: PropTypes.func.isRequired,
  canTap: PropTypes.func,
  warningLanes: PropTypes.arrayOf(PropTypes.object),
  onWarningTap: PropTypes.func,
  watchedLanes: PropTypes.arrayOf(PropTypes.object),
  onWatchedTap: PropTypes.func,
  warningFooter: PropTypes.shape({
    showAttribution: PropTypes.bool.isRequired,
    stale: PropTypes.bool.isRequired,
    lastCheckedAt: PropTypes.string,
    attribution: PropTypes.string.isRequired,
    href: PropTypes.string.isRequired,
  }),
};
