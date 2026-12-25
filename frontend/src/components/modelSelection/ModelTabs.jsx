import PropTypes from 'prop-types';
import { modelLabel } from '../../utils/modelLabels.js';
import InfoTip from '../InfoTip.jsx';

/**
 * The run type sub-tabs, each naming its active model.
 *
 * @param {object} props
 * @param {object[]} props.tabs - the run types the reader may see
 * @param {string} props.activeTab - the active run type key
 * @param {object} props.configs - the active model keyed by run type
 * @param {Function} props.onSelect - selects a run type in the hash
 */
export default function ModelTabs({ tabs, activeTab, configs, onSelect }) {
  return (
    <div className="flex gap-6 border-b border-line flex-wrap">
      {tabs.map((tab) => (
        <span key={tab.key} className="inline-flex items-center gap-1">
          <button
            onClick={() => onSelect(tab.key, { replace: true })}
            className={`pb-2 text-sm font-medium transition-colors border-b-2 max-[639px]:min-h-11 ${
              activeTab === tab.key
                ? 'text-on border-on'
                : 'text-ink-2 hover:text-ink border-transparent'
            }`}
            data-testid={`config-tab-${tab.key}`}
          >
            {tab.label}
            <span className="ml-2 text-xs opacity-60">
              ({modelLabel(configs[tab.key]) || modelLabel('HAIKU')})
            </span>
          </button>
          <InfoTip text={tab.tip} />
        </span>
      ))}
    </div>
  );
}

ModelTabs.propTypes = {
  tabs: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    tip: PropTypes.string.isRequired,
  })).isRequired,
  activeTab: PropTypes.string.isRequired,
  configs: PropTypes.object.isRequired,
  onSelect: PropTypes.func.isRequired,
};
