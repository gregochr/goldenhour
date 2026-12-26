import { useEffect, useRef, useState } from 'react';
import { startSkyEvalCheck } from '../api/skyRatingEvalApi.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { SKY_CHECK_RUN, claimPaidRun, releasePaidRun } from '../utils/paidRuns.js';
import { BUSY_MESSAGE } from '../utils/startRunOptions.js';
import usePaidRunOut from './usePaidRunOut.js';

/**
 * The Sky Eval Run a check panel: whether it is open, what it opens with, and the submit, which bills. On a
 * successful submit the panel closes, {@code onStarted} runs and the overview is reloaded.
 *
 * <p>The check is recorded in {@code utils/paidRuns.js} until it is answered, so a view opened meanwhile cannot send a
 * second one. An answer that arrives after its own view has gone does nothing with it; the view open then reloads.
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
  const submitting = usePaidRunOut(SKY_CHECK_RUN);
  const [submitError, setSubmitError] = useState(null);
  const panelRef = useRef(null);
  // Set in the effect as well as cleared, so that StrictMode's second mount counts as mounted.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // A check sent by a view since left has no one to reload for it: the view that sees it answered does.
  const sentHere = useRef(false);
  const wasOut = useRef(submitting);
  useEffect(() => {
    if (wasOut.current && !submitting && !sentHere.current) void load(true);
    wasOut.current = submitting;
  }, [submitting, load]);

  const openPanel = (models) => {
    setPrefill(models);
    setSubmitError(null);
    setPanelKey((k) => k + 1);
    setPanelOpen(true);
  };

  const closePanel = () => setPanelOpen(false);

  const submit = async (body) => {
    if (!claimPaidRun(SKY_CHECK_RUN)) return;
    sentHere.current = true;
    setSubmitError(null);
    try {
      const res = await startSkyEvalCheck(body);
      if (!mounted.current) return;
      expectRun(res.data?.runIds?.[0] ?? null);
      setPanelOpen(false);
      onStarted();
      await load(true);
    } catch (err) {
      const fallback = err?.message || 'Failed to start the check';
      // A 409's own sentence names the busy model, which tells the reader which one to untick.
      setSubmitError(apiErrorMessage(err, err?.response?.status === 409 ? BUSY_MESSAGE : fallback));
    } finally {
      releasePaidRun(SKY_CHECK_RUN);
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
