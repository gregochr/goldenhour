import PropTypes from 'prop-types';
import Segmented from '../data/Segmented.jsx';
import { modelLabel } from '../../utils/modelLabels.js';
import { Swatch } from './parts.jsx';

const CHIP_BASE =
  'inline-flex min-h-7 cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-full border px-[11px] py-1 tabular-nums text-meta focus-visible:outline-2';
// The focus ring is inset and `on-ink` on the pressed (light) fill, where `focus` would be 1.8:1.
const CHIP_ON = `${CHIP_BASE} border-on bg-on text-on-ink focus-visible:-outline-offset-2 focus-visible:outline-on-ink`;
const CHIP_OFF = `${CHIP_BASE} border-edge bg-chip text-ink-2 hover:border-ink-3 hover:text-ink focus-visible:outline-focus`;

const QUICK = [{ value: 'inUse', label: 'In use' }, { value: 'all', label: 'All' }];

/**
 * The chart's model row: the "In use" and "All" quick choices (lit only when that is the choice) and one chip per
 * model with ratings; a pressed chip is drawn in the chart.
 */
export default function AccuracyChips({ available, shown, kind, onQuick, onToggle }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Segmented
        label="Models shown"
        options={QUICK}
        value={kind}
        onChange={onQuick}
        testId="sky-eval-chart-models"
      />
      <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="Models in the chart">
        {available.map((model) => (
          <button
            key={model}
            type="button"
            aria-pressed={shown.includes(model)}
            onClick={() => onToggle(model)}
            className={shown.includes(model) ? CHIP_ON : CHIP_OFF}
            data-testid={`sky-eval-chart-chip-${model}`}
          >
            <Swatch model={model} />
            {modelLabel(model)}
          </button>
        ))}
      </div>
    </div>
  );
}

AccuracyChips.propTypes = {
  available: PropTypes.arrayOf(PropTypes.string).isRequired,
  shown: PropTypes.arrayOf(PropTypes.string).isRequired,
  kind: PropTypes.oneOf(['all', 'inUse', 'custom']).isRequired,
  onQuick: PropTypes.func.isRequired,
  onToggle: PropTypes.func.isRequired,
};
