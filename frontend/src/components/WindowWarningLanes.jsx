import PropTypes from 'prop-types';
import {
  activeFooter, creditLaneKey, footerLayout, shownWarningLanes,
} from './windowGlanceLanesModel.js';
import { WarningFooterItem, WarningLane } from './WindowGlanceLanesParts.jsx';

/**
 * Which lane of this group carries the credit, if any. A phone day reads in severity order, so there it is the last
 * one listed, not the lowest desktop row.
 */
function creditKeyOf(active, shown, phone) {
  if (!active?.showAttribution) return null;
  return phone ? shown.at(-1)?.key ?? null : creditLaneKey(shown);
}

/**
 * The Met Office warning lanes drawn BEFORE a day's sunrise and sunset cards (weather-warnings-plan.md W3): Amber,
 * Red and any level this client does not know. Yellow ones lead the day block under the cards instead
 * (yellow-warnings-below-cards-plan.md). The licence's credit prints once for this group, on the same line as its last
 * lane, beside its button. The stale line keeps its own row here even with no lane above, and carries its own credit
 * only when no lane above or below does.
 *
 * <p>Desktop and tablet draw one list on the matrix's columns; a phone passes its {@code date} and gets that day's cell.
 *
 * @param {object}   props
 * @param {Array}    props.warningLanes the lanes above the cards, from {@code buildWarningLanes}, each with a
 *                   {@code tappable} flag
 * @param {?string}  [props.date] the phone's day, or null for the whole grid
 * @param {?object}  [props.footer] the source line ({@code showAttribution}, {@code stale}, {@code lastCheckedAt},
 *                   {@code attribution}, {@code href}); null draws none
 * @param {function} [props.onTap] called with the pressed warning lane
 * @param {boolean}  [props.creditElsewhere] a lane under the cards carries the credit in this scope
 */
export default function WindowWarningLanes({
  warningLanes, date = null, footer = null, onTap = null, creditElsewhere = false,
}) {
  const phone = date !== null;
  const shown = shownWarningLanes(warningLanes, date);
  const active = activeFooter(footer);
  if (shown.length === 0 && active === null) return null;
  const creditKey = creditKeyOf(active, shown, phone);
  const credited = creditKey !== null || creditElsewhere;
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
  creditElsewhere: PropTypes.bool,
  footer: PropTypes.shape({
    showAttribution: PropTypes.bool.isRequired,
    stale: PropTypes.bool.isRequired,
    lastCheckedAt: PropTypes.string,
    attribution: PropTypes.string.isRequired,
    href: PropTypes.string.isRequired,
  }),
};
