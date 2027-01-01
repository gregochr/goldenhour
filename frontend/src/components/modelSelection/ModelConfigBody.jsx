import PropTypes from 'prop-types';
import ErrorBanner from '../shared/ErrorBanner.jsx';
import BatchInfoPanel from './BatchInfoPanel.jsx';
import CostTable from './CostTable.jsx';
import LowCloudBlendCard from './LowCloudBlendCard.jsx';
import ModelCard from './ModelCard.jsx';
import { AboutModelConfig, AskModelNote, AuroraThinkingNote } from './ModelNotes.jsx';
import ModelTabs from './ModelTabs.jsx';
import { CONFIG_TABS, isAskTab, isBatchTab } from './modelConfig.js';

/**
 * The loaded screen: the run type tabs, the active tab's model cards, its notes and its costs.
 *
 * @param {object} props
 * @param {object} props.config - what {@code useModelConfig} returns
 * @param {object} props.blend - what {@code useLowCloudBlend} returns
 * @param {string} props.activeTab - the active run type key
 * @param {boolean} props.isAdmin - whether the admin-only run types show
 * @param {Function} props.onSelectTab - selects a run type in the hash
 */
export default function ModelConfigBody({
  config, blend, activeTab, isAdmin, onSelectTab,
}) {
  const {
    availableModels, configs, costProfiles, allowedByRunType, tokenRates, gbpPerUsd,
    error, success, switching, held, handleModelSwitch,
  } = config;
  const visibleTabs = CONFIG_TABS.filter((t) => !t.adminOnly || isAdmin);

  const activeModelForTab = configs[activeTab] || 'HAIKU';
  const activeProfile = costProfiles?.[activeTab];
  // A run type the backend narrows shows only the models it accepts (every run type but briefing
  // text and the two batch ones leaves out Haiku 5.5 with thinking; Ask is narrower still). A run
  // type it does not list shows every model.
  const allowedForTab = allowedByRunType[activeTab];
  const modelsForTab = allowedForTab
    ? availableModels.filter((m) => allowedForTab.includes(m))
    : availableModels;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-ink mb-2">Model Configuration</h2>
        <p className="text-sm text-ink-2 mb-4">
          Choose which Claude model to use for each forecast run type.
        </p>
      </div>

      {/* Config type sub-tabs */}
      <ModelTabs tabs={visibleTabs} activeTab={activeTab} configs={configs} onSelect={onSelectTab} />

      <ErrorBanner message={error} />

      {/* A low-cloud save that failed: the batch tabs say it on their card, every other tab here */}
      {!isBatchTab(activeTab) && blend.error && (
        <div role="alert">
          <ErrorBanner message={blend.error} data-testid="low-cloud-blend-error" />
        </div>
      )}

      {success && (
        <div className="bg-ok/15 border border-ok/50 text-ok px-4 py-3 rounded-lg text-sm">
          {success}
        </div>
      )}

      {/* Model cards for the active tab */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {modelsForTab.map((model) => (
          <ModelCard
            key={model}
            model={model}
            activeTab={activeTab}
            isActive={model === activeModelForTab}
            switching={switching || held.includes(activeTab)}
            profile={activeProfile}
            rates={tokenRates?.[model]}
            gbpPerUsd={gbpPerUsd}
            onSwitch={handleModelSwitch}
          />
        ))}
      </div>

      {/* Batch: the low-cloud blend checkboxes */}
      {isBatchTab(activeTab) && <LowCloudBlendCard activeTab={activeTab} blend={blend} />}

      {/* Ask: why the list is short, and that there is no thinking switch */}
      {isAskTab(activeTab) && <AskModelNote models={modelsForTab} />}

      {/* Aurora: how thinking is set (no toggle) */}
      {activeTab === 'AURORA_EVALUATION' && <AuroraThinkingNote />}

      {/* Batch: informational panel */}
      {isBatchTab(activeTab) && <BatchInfoPanel />}

      {/* Measured cost table for the active run type */}
      <CostTable
        activeTab={activeTab}
        profile={activeProfile}
        gbpPerUsd={gbpPerUsd}
        models={modelsForTab}
        activeModel={activeModelForTab}
      />

      <AboutModelConfig />
    </div>
  );
}

ModelConfigBody.propTypes = {
  config: PropTypes.shape({
    availableModels: PropTypes.arrayOf(PropTypes.string).isRequired,
    configs: PropTypes.object.isRequired,
    costProfiles: PropTypes.object,
    allowedByRunType: PropTypes.object.isRequired,
    tokenRates: PropTypes.object,
    gbpPerUsd: PropTypes.number,
    error: PropTypes.string,
    success: PropTypes.string,
    switching: PropTypes.bool.isRequired,
    held: PropTypes.arrayOf(PropTypes.string).isRequired,
    handleModelSwitch: PropTypes.func.isRequired,
  }).isRequired,
  blend: PropTypes.object.isRequired,
  activeTab: PropTypes.string.isRequired,
  isAdmin: PropTypes.bool.isRequired,
  onSelectTab: PropTypes.func.isRequired,
};
