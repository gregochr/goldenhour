import PropTypes from 'prop-types';
import { groupPicksByRegion } from '../../utils/subRegionCopy.js';

/**
 * The held picks while the picker is closed, one row for each region.
 *
 * @param {object} props
 * @param {Array<{areaId: number, name: string, regionName: string}>} props.picks
 */
export default function SubRegionPicks({ picks }) {
  return (
    <dl className="flex flex-col gap-1.5 mb-2" data-testid="sub-regions-picks">
      {groupPicksByRegion(picks).map((group) => (
        <div key={group.regionName} className="flex gap-4">
          <dt className="w-32 shrink-0 text-xs text-ink-3 pt-0.5">{group.regionName}</dt>
          <dd className="text-sm text-ink">{group.names.join(', ')}</dd>
        </div>
      ))}
    </dl>
  );
}

SubRegionPicks.propTypes = {
  picks: PropTypes.arrayOf(PropTypes.shape({
    name: PropTypes.string.isRequired,
    regionName: PropTypes.string.isRequired,
  })).isRequired,
};
