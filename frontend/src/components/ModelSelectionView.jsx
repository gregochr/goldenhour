import { useCallback } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import useHashSelection from '../hooks/useHashSelection.js';
import useSettledPress from '../hooks/useSettledPress.js';
import useModelConfig from '../hooks/useModelConfig.js';
import useLowCloudBlend from '../hooks/useLowCloudBlend.js';
import ModelConfigBody from './modelSelection/ModelConfigBody.jsx';
import { CONFIG_TABS } from './modelSelection/modelConfig.js';

export { batchDescriptionFor, modelInfoFor } from './modelSelection/modelConfig.js';

/** The tab shown when the hash names no (visible) run type. */
const DEFAULT_TAB = 'AURORA_EVALUATION';

/** Reads {@code #manage/models/{RUN_TYPE}}: the first segment if it is a known run type (visibility is checked later). */
const parseTabSegments = (segments) => (CONFIG_TABS.some((t) => t.key === segments[0]) ? segments[0] : null);

/** A run type's hash path. */
const formatTab = (key) => key;

/**
 * Admin-only view for selecting the active evaluation model per run type.
 */
export default function ModelSelectionView() {
  const { isAdmin } = useAuth();
  const { selectedId: hashTab, select: selectHashTab } = useHashSelection('models', {
    parse: parseTabSegments,
    format: formatTab,
  });
  const config = useModelConfig();
  // Held here, so that changing tab keeps it.
  const blend = useLowCloudBlend();
  // A tab press rewrites the entry, so it waits out a closing dialog (`useSettledPress`).
  const press = useSettledPress();
  const selectTab = useCallback((key, options) => press(() => selectHashTab(key, options)), [press, selectHashTab]);
  // Visibility is checked here, not in parse: a run type the reader cannot see falls back to the default.
  const hashTabVisible = CONFIG_TABS.some((t) => t.key === hashTab && (!t.adminOnly || isAdmin));
  const activeTab = hashTabVisible ? hashTab : DEFAULT_TAB;

  if (config.loading) {
    return (
      <div className="card">
        <p className="text-ink-2">Loading models...</p>
      </div>
    );
  }

  if (config.error && config.availableModels.length === 0) {
    return (
      <div className="card border border-danger bg-danger/10">
        <p className="text-danger font-medium mb-2">Error loading models</p>
        <p className="text-danger-2 text-sm">{config.error}</p>
        {blend.error && <p role="alert" className="text-danger-2 text-sm">{blend.error}</p>}
      </div>
    );
  }

  return (
    <ModelConfigBody config={config} blend={blend} activeTab={activeTab} isAdmin={isAdmin} onSelectTab={selectTab} />
  );
}
