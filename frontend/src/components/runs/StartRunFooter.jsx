import PropTypes from 'prop-types';
import { pluralLocations } from './StartRunScope.jsx';
import { START_GROUPS, isBatchOption } from '../../utils/startRunOptions.js';
import { textButtonClass } from '../users/userFormClasses.js';
import { ignoreHeldKey } from '../../utils/paidRuns.js';

/** The footer's scope: regions and locations for a batch, the location count for a tide option, nothing otherwise. */
function footerScope(selected, coverage) {
  const { batchRegions, regions, batchSelection, tideSummary, historySummary } = coverage;
  if (isBatchOption(selected) && batchRegions) {
    const locationCount = regions.filter((r) => batchSelection.has(r.id)).reduce((sum, r) => sum + r.locationCount, 0);
    return `${batchSelection.size} of ${regions.length} region${regions.length === 1 ? '' : 's'} · ${pluralLocations(locationCount)}`;
  }
  if (selected === 'tide-data' && tideSummary) return pluralLocations(tideSummary.total);
  if (selected === 'tide-history' && historySummary) return pluralLocations(historySummary.total);
  return null;
}

/**
 * The Start a run panel's footer: the chosen option's scope, Cancel and {@code Start {option}}.
 *
 * @param {object} props
 * @param {string} props.selected the chosen option's key
 * @param {object} props.coverage what a run would cover ({@code useStartRunScope})
 * @param {boolean} props.disabled whether Start refuses a press
 * @param {() => void} props.onCancel closes the panel
 * @param {() => void} props.onStart starts the chosen option
 */
export default function StartRunFooter({ selected, coverage, disabled, onCancel, onStart }) {
  const startLabel = START_GROUPS.flatMap((g) => g.options).find((o) => o.key === selected).startLabel;
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-[18px] py-3 max-[639px]:px-4"
      data-testid="start-run-footer"
    >
      <p className="min-w-0 flex-1 text-xs text-ink-3" data-testid="start-run-scope">
        {footerScope(selected, coverage)}
      </p>
      <button type="button" className={textButtonClass} onClick={onCancel} data-testid="start-run-cancel">
        Cancel
      </button>
      {/* aria-disabled, not disabled: pressing Start must not drop the focus to the page while the run is sent. */}
      <button
        type="button"
        className="btn-primary text-sm aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-on max-[639px]:min-h-11"
        onClick={onStart}
        onKeyDown={ignoreHeldKey}
        aria-disabled={disabled}
        data-testid="start-run-submit"
      >
        {startLabel}
      </button>
    </div>
  );
}

StartRunFooter.propTypes = {
  selected: PropTypes.string.isRequired,
  coverage: PropTypes.shape({
    batchRegions: PropTypes.array,
    regions: PropTypes.arrayOf(PropTypes.shape({
      id: PropTypes.number.isRequired,
      locationCount: PropTypes.number.isRequired,
    })).isRequired,
    batchSelection: PropTypes.instanceOf(Set).isRequired,
    tideSummary: PropTypes.shape({ total: PropTypes.number.isRequired }),
    historySummary: PropTypes.shape({ total: PropTypes.number.isRequired }),
  }).isRequired,
  disabled: PropTypes.bool.isRequired,
  onCancel: PropTypes.func.isRequired,
  onStart: PropTypes.func.isRequired,
};
