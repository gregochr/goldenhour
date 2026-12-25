import { useEffect, useRef, useState } from 'react';
import { startSkyEvalCheck } from '../api/skyRatingEvalApi.js';
import { apiErrorMessage } from '../utils/apiError.js';

/**
 * The Sky Eval Run a check panel: whether it is open, what it opens with, and the submit, which bills. On a
 * successful submit the panel closes, {@code onStarted} runs and the overview is reloaded.
 *
 * @param {object} options
 * @param {(runId: number|null) => void} options.expectRun names the new run to open; called before the reload
 * @param {(force: boolean) => Promise<void>} options.load reloads the overview
 * @param {() => void} options.onStarted called once the check has started
 * @returns {object} `panelOpen`, `panelKey` (changes on each opening), `prefill`, `submitting`, `submitError`,
 *   `panelRef` (scrolled into view on each opening), `openPanel(models)`, `closePanel()` and `submit(body)`
 */
export function useRunCheck({ expectRun, load, onStarted }) {
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelKey, setPanelKey] = useState(0);
  const [prefill, setPrefill] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const panelRef = useRef(null);

  const openPanel = (models) => {
    setPrefill(models);
    setSubmitError(null);
    setPanelKey((k) => k + 1);
    setPanelOpen(true);
  };

  const closePanel = () => setPanelOpen(false);

  const submit = async (body) => {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await startSkyEvalCheck(body);
      expectRun(res.data?.runIds?.[0] ?? null);
      setPanelOpen(false);
      onStarted();
      await load(true);
    } catch (err) {
      setSubmitError(apiErrorMessage(err, err?.message || 'Failed to start the check'));
    } finally {
      setSubmitting(false);
    }
  };

  // A lane's "Run a check" link can sit far down the page; the panel it opens is at the top.
  useEffect(() => {
    if (panelOpen) panelRef.current?.scrollIntoView?.({ block: 'start' });
  }, [panelOpen, panelKey]);

  return {
    panelOpen, panelKey, prefill, submitting, submitError, panelRef, openPanel, closePanel, submit,
  };
}
