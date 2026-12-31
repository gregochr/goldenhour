import PropTypes from 'prop-types';
import {
  levelClasses, levelWord, warningHazardPhrase, warningLabel,
} from '../utils/warnings.js';
import { WarningCredit, WarningFooter } from './WarningChip.jsx';
import BookmarkMark from './shared/BookmarkMark.jsx';
import TopicIcon from './map/TopicIcon.jsx';
import Facts from './shared/Facts.jsx';
import { WATCH_NO_WINDOW_LINE } from '../utils/watchedDates.js';
import {
  isDecorated, laneEdges, longWeekday, showsPeak, spokenTail, warningSpan,
} from './windowGlanceLanesModel.js';

/** A place's rating in stars, read out as "4 stars": a place never takes the verdict words an area does. */
function PlaceStars({ rating }) {
  return (
    <span className="whitespace-nowrap" data-rating={rating}>
      <span aria-hidden="true">{`${rating}★`}</span>
      <span className="sr-only">{`${rating} ${rating === 1 ? 'star' : 'stars'}`}</span>
    </span>
  );
}

PlaceStars.propTypes = { rating: PropTypes.number.isRequired };

/**
 * A watched date's plan clause: {@code sunrise 07:54, best Crimdon Beach 4★, tide on the light ›}. The arrow
 * is decoration. A plan-less (meteor) date reads {@code clear-sky check on the night}.
 */
export function WatchedPlan({ plan, arrow = true, showDay = false }) {
  if (!plan) return <>{WATCH_NO_WINDOW_LINE}</>;
  const items = [
    `${showDay && plan.dow ? `${plan.dow} ` : ''}${plan.event}`,
    plan.best && (
      <>
        {`best ${plan.best.name}`}
        {' '}
        <PlaceStars rating={plan.best.rating} />
      </>
    ),
    plan.tideOnLight && 'tide on the light',
  ].filter(Boolean);
  if (arrow) {
    // The arrow rides the last fact so the row's hidden separators never speak before a decoration.
    items[items.length - 1] = (
      <>
        {items[items.length - 1]}
        <span aria-hidden="true">{' ›'}</span>
      </>
    );
  }
  return <Facts items={items} />;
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
export function WatchedLane({ lane, phone, onTap }) {
  const tappable = lane.tappable === true && typeof onTap === 'function';
  const Tag = tappable ? 'button' : 'div';
  return (
    <li
      className="wf-lane-item"
      data-testid="wf-watched-lane-item"
      style={phone ? undefined : { '--ls': lane.startCol, '--le': lane.endCol + 1, '--lr': lane.row }}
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
    row: PropTypes.number.isRequired,
    tappable: PropTypes.bool,
  }).isRequired,
  phone: PropTypes.bool.isRequired,
  onTap: PropTypes.func,
};

/**
 * One Met Office warning lane (Fell F5d): a filled level chip in the official colour from {@code utils/warnings.js}
 * (the level word, never an icon or a triangle), then the hazard in plain ink ("Warning: rain"), and "Updated" for a
 * re-issued warning. The day's last warning lane also carries the attribution ({@code footer}), on the same line and
 * beside the button, never inside it (a link may not nest in a button). A button that opens the first window on the map when the strip can open it, else plain text. Its
 * name is built from its content, so the visible words are in it (WCAG 2.5.3).
 */
export function WarningLane({ lane, phone, date, onTap, footer = null }) {
  const { warning } = lane;
  const label = warningLabel(warning);
  if (label == null) return null;
  const span = warningSpan(lane, phone ? date : null);
  const tappable = lane.tappable === true && typeof onTap === 'function';
  const inner = (
    <>
      <span
        className={`wf-wchip ${levelClasses(warning.level)}`}
        data-testid="wf-warning-lane-chip"
      >
        {levelWord(warning.level)}
      </span>
      {' '}
      <span className="wf-wlane-text">{warningHazardPhrase(warning)}</span>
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
      <div className="wf-wline">
        {tappable ? (
          <button
            type="button"
            className="wf-wlane"
            data-testid="wf-warning-lane"
            data-level={warning.level}
            onClick={() => onTap(lane)}
          >
            {inner}
          </button>
        ) : (
          <div className="wf-wlane" data-testid="wf-warning-lane" data-level={warning.level}>{inner}</div>
        )}
        {footer && (
          <span className="wf-wcredit tabular-nums text-meta leading-snug text-ink-3" data-testid="wf-warning-lane-credit">
            <WarningCredit stale={footer.stale} attribution={footer.attribution} href={footer.href} />
          </span>
        )}
      </div>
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
  footer: PropTypes.shape({
    stale: PropTypes.bool,
    attribution: PropTypes.string,
    href: PropTypes.string,
  }),
};

/**
 * The source line under the warning lanes, in the warnings' own columns ({@code start} / {@code end}) and on the row
 * after them; a phone has no columns. With a warning above it, only the stale line: the credit is on that lane.
 */
export function WarningFooterItem({ footer, phone, start, end, row, creditElsewhere }) {
  return (
    <li
      className="wf-lane-item wf-warnfoot"
      data-testid="wf-warning-lane-footer"
      style={phone ? undefined : { '--ls': start, '--le': end, '--lr': row }}
    >
      <WarningFooter
        showAttribution={footer.showAttribution}
        stale={footer.stale}
        lastCheckedAt={footer.lastCheckedAt}
        attribution={footer.attribution}
        href={footer.href}
        creditElsewhere={creditElsewhere}
      />
    </li>
  );
}

WarningFooterItem.propTypes = {
  footer: PropTypes.shape({
    showAttribution: PropTypes.bool,
    stale: PropTypes.bool,
    lastCheckedAt: PropTypes.string,
    attribution: PropTypes.string,
    href: PropTypes.string,
  }).isRequired,
  phone: PropTypes.bool.isRequired,
  start: PropTypes.number.isRequired,
  end: PropTypes.number.isRequired,
  row: PropTypes.number.isRequired,
  creditElsewhere: PropTypes.bool.isRequired,
};

/** The visible name, PEAK tag, detail and watched plan of one topic lane, then its spoken tail. */
function TopicLaneContent({ lane, date, decorated, tappable, route }) {
  const phone = date !== null;
  // The plan clause only when a plan was found; a multi-day lane on the desktop names the plan's day in it.
  const watchedPlan = decorated ? lane.watched.plan : null;
  return (
    <>
      <TopicIcon type={lane.type} className="wf-topic-ico-inline wf-lane-ico" />
      {decorated && <BookmarkMark className="wf-wt-mark" />}
      <span className="wf-lane-name">{lane.name}</span>
      {showsPeak(lane, date) && (
        <span className="wf-lane-peak" aria-hidden="true">Peak</span>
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
      <span className="sr-only">{spokenTail(lane, date, decorated && route === 'watched' ? route : null, decorated)}</span>
    </>
  );
}

TopicLaneContent.propTypes = {
  lane: PropTypes.object.isRequired,
  date: PropTypes.string,
  decorated: PropTypes.bool.isRequired,
  tappable: PropTypes.bool.isRequired,
  route: PropTypes.any,
};

/**
 * One topic lane: an {@code <li>} holding a button (or, with no route, plain text: D5) in the lane's colour, on the
 * desktop's columns and row. {@code date} is the phone's day, null on the desktop.
 */
export function TopicLane({ lane, date, canTap, onTap }) {
  const phone = date !== null;
  const { startsBefore, endsAfter } = laneEdges(lane, date);
  // A lane with no route is text, not a control that opens nothing (D5). The same class draws both.
  const route = canTap(lane, date);
  const tappable = Boolean(route);
  const Tag = tappable ? 'button' : 'div';
  // A topic lane that carries a watched entry wears its mark and plan (never replaced: the two-question rule).
  const decorated = isDecorated(lane, date);
  return (
    <li
      className="wf-lane-item"
      style={phone ? undefined : { '--ls': lane.startCol, '--le': lane.endCol + 1, '--lr': lane.row }}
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
        onClick={tappable ? (event) => onTap(lane, event.currentTarget, date) : undefined}
      >
        <TopicLaneContent lane={lane} date={date} decorated={decorated} tappable={tappable} route={route} />
      </Tag>
    </li>
  );
}

TopicLane.propTypes = {
  lane: PropTypes.object.isRequired,
  date: PropTypes.string,
  canTap: PropTypes.func.isRequired,
  onTap: PropTypes.func.isRequired,
};
