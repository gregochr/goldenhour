import PropTypes from 'prop-types';
import { SubRegionCount } from './SubRegionPicker.jsx';

/**
 * The phone sheet's pinned header: the title, the status line and the count.
 *
 * @param {object} props
 * @param {string|null} props.statusLine
 * @param {number} props.count how many are chosen
 * @param {number} props.limit
 * @param {boolean} props.read the picker is read-only
 */
export default function SubRegionSheetHeader({ statusLine, count, limit, read }) {
  return (
    <div className="flex flex-col gap-1" data-testid="sub-regions-sheet-header">
      <h2 className="text-base font-semibold text-ink">Your sub-regions</h2>
      {statusLine && <p className="text-xs text-ink-2">{statusLine}</p>}
      <SubRegionCount count={count} limit={limit} read={read} testId="sub-regions-sheet-count" />
    </div>
  );
}

SubRegionSheetHeader.propTypes = {
  statusLine: PropTypes.string,
  count: PropTypes.number.isRequired,
  limit: PropTypes.number.isRequired,
  read: PropTypes.bool.isRequired,
};
