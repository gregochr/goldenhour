import { useEffect, useRef, useState } from 'react';
import { getAvailableModels, setActiveModel } from '../api/modelsApi.js';
import { CONFIG_TABS } from '../components/modelSelection/modelConfig.js';
import { modelLabel } from '../utils/modelLabels.js';

/** How long a transient success banner stays on screen before it clears itself. */
const SUCCESS_BANNER_MS = 3000;

/**
 * The model saves still on their way, held outside the screen: a save goes on when the reader leaves. A screen opened
 * meanwhile holds that run type's buttons until it answers, says so if it failed, and reads the list again, since its
 * first read may have been answered from before the save landed.
 */
const saves = new Set();
/** How many saves have been sent, so a read that a newer save overtook is not adopted. */
let savesSent = 0;

/** Sends a switch and keeps it in {@link saves} until it settles. */
function sendSwitch(runType, model) {
  const entry = { runType, save: setActiveModel(runType, model) };
  savesSent += 1;
  saves.add(entry);
  const done = () => saves.delete(entry);
  entry.save.then(done, done);
  return entry.save;
}

/** What a switch that failed is said as. */
const switchFailed = (runType) => `Failed to switch model for ${runType}`;

/**
 * Waits out the saves an earlier visit left, naming each that failed, then reads the list.
 *
 * @returns {Promise<object|null>} the list as the server holds it, or null once the screen has gone (nothing is read)
 */
async function followSaves(earlier, hasLeft, onFailed) {
  let waiting = earlier;
  for (;;) {
    const sent = savesSent;
    await Promise.all(waiting.map(({ save, runType }) => save.catch(() => onFailed(runType))));
    if (hasLeft()) return null;
    const data = await getAvailableModels();
    if (sent === savesSent) return data;
    waiting = [...saves];
  }
}

/**
 * The Model Config payload, loaded once, and the save of a run type's active model.
 *
 * @returns {object} the served data, the loading, error, success and switching flags, the run types {@code held} by a
 *   save from an earlier visit, and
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
  const [held, setHeld] = useState(() => [...saves].map(({ runType }) => runType));
  // Set at once, so a second press in the same instant as the first is refused too.
  const saving = useRef(false);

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
    let left = false;
    const adopt = (data) => {
      // available is now [{name, version}, ...] — extract names for backward compat
      const available = (data.available || []).map((m) => (typeof m === 'string' ? m : m.name));
      setAvailableModels(available);
      setConfigs(data.configs || {});
      setCostProfiles(data.costProfiles || null);
      setAllowedByRunType(data.allowedByRunType || {});
      setTokenRates(data.tokenRates || {});
      setGbpPerUsd(typeof data.gbpPerUsd === 'number' ? data.gbpPerUsd : null);
    };
    async function fetchModels() {
      const earlier = [...saves];
      try {
        setLoading(true);
        setError(null);
        adopt(await getAvailableModels());
      } catch (err) {
        setError('Failed to load available models');
        console.error(err);
      } finally {
        setLoading(false);
      }
      if (earlier.length === 0) return;
      try {
        const data = await followSaves(earlier, () => left, (runType) => setError(switchFailed(runType)));
        if (data && !left) adopt(data);
      } catch (err) {
        // A failed second read leaves what the first one showed.
        console.error(err);
      } finally {
        setHeld([]);
      }
    }
    void fetchModels();
    return () => { left = true; };
  }, []);

  const handleModelSwitch = async (runType, model) => {
    if (model === configs[runType] || saving.current || held.includes(runType)) return;

    try {
      saving.current = true;
      setSwitching(true);
      setError(null);
      setSuccess(null);
      const result = await sendSwitch(runType, model);
      setConfigs((prev) => ({ ...prev, [runType]: result.active }));
      const tabLabel = CONFIG_TABS.find((t) => t.key === runType)?.label || runType;
      setSuccess(`${tabLabel} model switched to ${modelLabel(result.active)}`);
    } catch (err) {
      setError(switchFailed(runType));
      console.error(err);
    } finally {
      saving.current = false;
      setSwitching(false);
    }
  };

  return {
    availableModels, configs, costProfiles, allowedByRunType, tokenRates, gbpPerUsd,
    loading, error, success, switching, held, handleModelSwitch,
  };
}
