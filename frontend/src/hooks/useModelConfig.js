import { useEffect, useState } from 'react';
import { getAvailableModels, setActiveModel } from '../api/modelsApi.js';
import { CONFIG_TABS } from '../components/modelSelection/modelConfig.js';
import { modelLabel } from '../utils/modelLabels.js';

/** How long a transient success banner stays on screen before it clears itself. */
const SUCCESS_BANNER_MS = 3000;

/**
 * The Model Config payload, loaded once, and the save of a run type's active model.
 *
 * @returns {object} the served data, the loading, error, success and switching flags, and
 *   {@code handleModelSwitch(runType, model)}
 */
export default function useModelConfig() {
  const [availableModels, setAvailableModels] = useState([]);
  const [configs, setConfigs] = useState({});
  const [costProfiles, setCostProfiles] = useState(null);
  const [allowedByRunType, setAllowedByRunType] = useState({});
  const [tokenRates, setTokenRates] = useState({});
  const [gbpPerUsd, setGbpPerUsd] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [switching, setSwitching] = useState(false);

  /**
   * Clears the success banner {@link SUCCESS_BANNER_MS} after it appears.
   *
   * <p>⚠️ The dismiss is an effect keyed on {@code success}, the idiom {@code RegisterPage}'s
   * cooldown already uses, and not a {@code setTimeout} armed by the
   * handlers. Those were bare calls placed *after* each handler's network await, so the callback
   * outlived the component: it ran against a torn-down tree and React's {@code dispatchSetState}
   * read a {@code window} that no longer existed. Vitest fails a run that records an unhandled
   * error while still reporting every test as passing — observed once in six full-suite runs.
   *
   * <p>⚠️ Do not move the timer back into the handlers, even with a cleanup. An unmount cleanup
   * cannot cancel a timer that does not exist yet: `ManageView` renders this behind
   * {@code activeTab === 'models'}, so switching tab mid-request unmounts it before the await
   * resolves, and the handler then arms a timer nothing owns. An effect has no such window — it
   * never runs after unmount, and a {@code setSuccess} on an unmounted component is a no-op — so
   * no {@code isMounted} guard is needed either.
   *
   * <p>The handler that shows a message (the model switch) clears {@code success} before its
   * await. The effect re-runs only when {@code success} changes, so the null committed in between
   * guarantees a newer message gets its own full window.
   */
  useEffect(() => {
    if (!success) return undefined;
    const timer = setTimeout(() => setSuccess(null), SUCCESS_BANNER_MS);
    return () => clearTimeout(timer);
  }, [success]);

  useEffect(() => {
    async function fetchModels() {
      try {
        setLoading(true);
        setError(null);
        const data = await getAvailableModels();
        // available is now [{name, version}, ...] — extract names for backward compat
        const available = (data.available || []).map((m) => (typeof m === 'string' ? m : m.name));
        setAvailableModels(available);
        setConfigs(data.configs || {});
        setCostProfiles(data.costProfiles || null);
        setAllowedByRunType(data.allowedByRunType || {});
        setTokenRates(data.tokenRates || {});
        setGbpPerUsd(typeof data.gbpPerUsd === 'number' ? data.gbpPerUsd : null);
      } catch (err) {
        setError('Failed to load available models');
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    void fetchModels();
  }, []);

  const handleModelSwitch = async (runType, model) => {
    if (model === configs[runType]) return;

    try {
      setSwitching(true);
      setError(null);
      setSuccess(null);
      const result = await setActiveModel(runType, model);
      setConfigs((prev) => ({ ...prev, [runType]: result.active }));
      const tabLabel = CONFIG_TABS.find((t) => t.key === runType)?.label || runType;
      setSuccess(`${tabLabel} model switched to ${modelLabel(result.active)}`);
    } catch (err) {
      setError(`Failed to switch model for ${runType}`);
      console.error(err);
    } finally {
      setSwitching(false);
    }
  };

  return {
    availableModels, configs, costProfiles, allowedByRunType, tokenRates, gbpPerUsd,
    loading, error, success, switching, handleModelSwitch,
  };
}
