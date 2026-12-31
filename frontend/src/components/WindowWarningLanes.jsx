import PropTypes from 'prop-types';
import { activeFooter, footerLayout, shownWarningLanes } from './windowGlanceLanesModel.js';
import { WarningFooterItem, WarningLane } from './WindowGlanceLanesParts.jsx';

/** Which of the lanes drawn here carries the credit: the last one, by row and then column (the phone's last). */
function creditLaneKey(shown, phone) {
  if (shown.length === 0) return null;
  if (phone) return shown[shown.length - 1].key;
  return shown.reduce((last, lane) => (lane.row > last.row || (lane.row === last.row && lane.startCol > last.startCol)
    ? lane : last)).key;
}

/**
 * The day's Met Office warning lanes, drawn BEFORE its sunrise and sunset cards (weather-warnings-plan.md W3), with the
 * licence's credit once: on the same line as the last lane, beside its button. The stale line keeps its own row, and
 * shows with no warning at all (with its own credit then).
 *
 * <p>Desktop and tablet draw one list on the matrix's columns; a phone passes its {@code date} and gets that day's cell.
 *
 * @param {object}   props
 * @param {Array}    props.warningLanes lanes from {@code buildWarningLanes}, each with a {@code tappable} flag
 * @param {?string}  [props.date] the phone's day, or null for the whole grid
 * @param {?object}  [props.footer] the source line ({@code showAttribution}, {@code stale}, {@code lastCheckedAt},
 *                   {@code attribution}, {@code href}); null draws none
 * @param {function} [props.onTap] called with the pressed warning lane
 */
export default function WindowWarningLanes({ warningLanes, date = null, footer = null, onTap = null }) {
  const phone = date !== null;
  const shown = shownWarningLanes(warningLanes, date);
  const active = activeFooter(footer);
  if (shown.length === 0 && active === null) return null;
  const creditKey = active?.showAttribution ? creditLaneKey(shown, phone) : null;
  const credited = creditKey !== null;
  // A line of its own for the stale admission, or for the credit when no lane is here to carry it.
  const line = active !== null && (active.stale || !credited);
  const { row, start, end } = footerLayout(shown);
  const list = (
    <ul className="wf-lanes" data-testid={phone ? undefined : 'wf-warning-lanes'}>
      {shown.map((lane) => (
        <WarningLane
          key={lane.key}
          lane={lane}
          phone={phone}
          date={date}
          onTap={onTap}
          footer={lane.key === creditKey ? active : null}
        />
      ))}
      {line && (
        <WarningFooterItem
          footer={active}
          phone={phone}
          start={start}
          end={end}
          row={row}
          creditElsewhere={credited}
        />
      )}
    </ul>
  );
  return phone ? <div className="wf-lanecell" data-testid="wf-warning-lanes-day">{list}</div> : list;
}

WindowWarningLanes.propTypes = {
  warningLanes: PropTypes.arrayOf(PropTypes.object).isRequired,
  date: PropTypes.string,
  onTap: PropTypes.func,
  footer: PropTypes.shape({
    showAttribution: PropTypes.bool.isRequired,
    stale: PropTypes.bool.isRequired,
    lastCheckedAt: PropTypes.string,
    attribution: PropTypes.string.isRequired,
    href: PropTypes.string.isRequired,
  }),
};
