import { useEffect, useRef, useState } from 'react';
import { getAvailableModels } from '../api/modelsApi.js';
import { CONFIG_TABS } from '../components/modelSelection/modelConfig.js';
import { modelLabel } from '../utils/modelLabels.js';
import {
  modelFailureSaid, modelSavesOut, modelSavesSent, sendModelSave, takeModelFailures,
} from '../utils/modelSaves.js';

/** How long a transient success banner stays on screen before it clears itself. */
const SUCCESS_BANNER_MS = 3000;

const LOAD_FAILED = 'Failed to load available models';

/**
 * Waits for the saves an earlier visit left, then reads the list again, since the first read may have been answered
 * from before a save landed. Each save is told of as soon as it answers, whatever the others do.
 *
 * @returns {Promise<object|null>} the list as the server holds it, or null once the screen has gone (nothing is read)
 */
async function followSaves(earlier, hasLeft, onSettled) {
  let waiting = earlier;
  for (;;) {
    const sent = modelSavesSent();
    await Promise.all(waiting.map((entry) => entry.save.then(
      (result) => onSettled(entry, result),
      () => onSettled(entry, null),
    )));
    if (hasLeft()) return null;
    const data = await getAvailableModels();
    if (sent === modelSavesSent()) return data;
    waiting = modelSavesOut();
  }
}

const NOTHING_SERVED = {
  availableModels: [], configs: {}, costProfiles: null, allowedByRunType: {}, tokenRates: {}, gbpPerUsd: null,
};

/** The served payload as the screen holds it. */
function fromPayload(data) {
  return {
    // available is now [{name, version}, ...] — extract names for backward compat
    availableModels: (data.available || []).map((m) => (typeof m === 'string' ? m : m.name)),
    configs: data.configs || {},
    costProfiles: data.costProfiles || null,
    allowedByRunType: data.allowedByRunType || {},
    tokenRates: data.tokenRates || {},
    gbpPerUsd: typeof data.gbpPerUsd === 'number' ? data.gbpPerUsd : null,
  };
}

/** {@code served} with this run type on {@code model}. */
function withActive(served, runType, model) {
  return { ...served, configs: { ...served.configs, [runType]: model } };
}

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
function useBannerDismiss(success, setSuccess) {
  useEffect(() => {
    if (!success) return undefined;
    const timer = setTimeout(() => setSuccess(null), SUCCESS_BANNER_MS);
    return () => clearTimeout(timer);
  }, [success, setSuccess]);
}

/**
 * Reads the list once the screen is up, then follows the saves an earlier visit left out. Sets {@code goneRef} once the
 * screen has been left. The setters are a component's own, so the effect runs once.
 */
function useServedModels({
  goneRef, setServed, setLoading, setError, setHeld,
}) {
  useEffect(() => {
    let left = false;
    goneRef.current = false;
    const adopt = (data) => setServed(fromPayload(data));
    // One save an earlier visit left has answered: let its run type go, and show or say what came of it.
    const settled = (entry, result) => {
      if (left) return;
      setHeld((types) => types.filter((type) => type !== entry.runType));
      if (result) {
        setServed((prev) => withActive(prev, entry.runType, result.active));
        return;
      }
      modelFailureSaid(entry);
      setError(entry.failure);
    };
    async function fetchModels() {
      const earlier = modelSavesOut();
      try {
        setLoading(true);
        setError(null);
        adopt(await getAvailableModels());
      } catch (err) {
        setError(LOAD_FAILED);
        console.error(err);
      } finally {
        setLoading(false);
      }
      if (left) return;
      // Saves refused while no screen was there to say so.
      const missed = takeModelFailures();
      if (missed.length > 0) setError(missed.join('. '));
      // Only what is still out stays held: a save can answer between the first draw and here.
      setHeld(earlier.map(({ runType }) => runType));
      if (earlier.length === 0) return;
      try {
        const data = await followSaves(earlier, () => left, settled);
        if (!data || left) return;
        adopt(data);
        setError((said) => (said === LOAD_FAILED ? null : said));
      } catch (err) {
        // A failed second read leaves what the first one showed.
        console.error(err);
      }
    }
    void fetchModels();
    return () => {
      left = true;
      goneRef.current = true;
    };
  }, [goneRef, setServed, setLoading, setError, setHeld]);
}

/**
 * After a failed save the server may hold the new model all the same: reads the list again and takes it, unless the
 * screen has gone or a newer save has been sent since. A failed read leaves what is shown.
 */
async function readAfterFailure(goneRef, setServed) {
  const sent = modelSavesSent();
  try {
    const data = await getAvailableModels();
    if (!goneRef.current && sent === modelSavesSent()) setServed(fromPayload(data));
  } catch (err) {
    console.error(err);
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
  const [served, setServed] = useState(NOTHING_SERVED);
  const { configs } = served;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [switching, setSwitching] = useState(false);
  const [held, setHeld] = useState(() => modelSavesOut().map(({ runType }) => runType));
  // Set at once, so a second press in the same instant as the first is refused too.
  const saving = useRef(false);
  const goneRef = useRef(false);

  useBannerDismiss(success, setSuccess);

  useServedModels({
    goneRef, setServed, setLoading, setError, setHeld,
  });

  const handleModelSwitch = async (runType, model) => {
    if (model === configs[runType] || saving.current || held.includes(runType)) return;

    let entry;
    try {
      saving.current = true;
      setSwitching(true);
      setError(null);
      setSuccess(null);
      entry = sendModelSave(runType, model);
      const result = await entry.save;
      setServed((prev) => withActive(prev, runType, result.active));
      const tabLabel = CONFIG_TABS.find((t) => t.key === runType)?.label || runType;
      setSuccess(`${tabLabel} model switched to ${modelLabel(result.active)}`);
    } catch (err) {
      // A screen that has been left keeps the refusal for the next one to say.
      if (!goneRef.current) {
        modelFailureSaid(entry);
        setError(entry.failure);
        void readAfterFailure(goneRef, setServed);
      }
      console.error(err);
    } finally {
      saving.current = false;
      setSwitching(false);
    }
  };

  return {
    ...served,
    loading, error, success, switching, held, handleModelSwitch,
  };
}
