import { useCallback, useRef, useState } from 'react';
import { fetchSchedulerJobs, fetchSchedulerSummary, fetchSolarPreview } from '../api/schedulerApi.js';

/**
 * What the Scheduler view reads from the server: the job list, the summary and the solar preview, each with its loading
 * and failure state. Each loader numbers its requests and applies only the latest one issued: a slow earlier response
 * (a poll still in flight when a switch reloads) must not overwrite a newer one.
 *
 * <p>It starts no requests and holds no effect: the view calls {@code refresh} through its visible poll, where its
 * place among the view's effects is kept.
 *
 * @param {{current: HTMLElement|null}} rootRef the view's root, for the hidden-pane check
 * @returns {object} {@code {jobs, summary, loading, loaded, error, preview, previewFailed, loadJobs, loadPreview,
 *   reload, registerDayReload, refresh}}; {@code reload} resolves with the re-read jobs, or null when that read failed
 */
export default function useSchedulerData(rootRef) {
  const [jobs, setJobs] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  const [preview, setPreview] = useState(null);
  const [previewFailed, setPreviewFailed] = useState(false);

  const jobsRequest = useRef(0);
  const summaryRequest = useRef(0);
  const previewRequest = useRef(0);
  const loadedOnce = useRef(false);
  // The mounted Day tab's day reload, so a change to a job re-reads the picture too (null when the tab is not mounted).
  const dayReload = useRef(null);

  const loadPreview = useCallback(async () => {
    const id = ++previewRequest.current;
    try {
      const data = await fetchSolarPreview();
      if (id !== previewRequest.current) return;
      setPreview(data);
      setPreviewFailed(false);
    } catch {
      if (id !== previewRequest.current) return;
      setPreviewFailed(true);
    }
  }, []);

  // The summary is chrome (the meta line and the chip counts): a failed read keeps the last one and says nothing.
  const loadSummary = useCallback(async () => {
    const id = ++summaryRequest.current;
    try {
      const data = await fetchSchedulerSummary();
      if (id !== summaryRequest.current) return;
      setSummary(data ?? null);
    } catch {
      // Keep what is on screen.
    }
  }, []);

  const loadJobs = useCallback(async () => {
    const id = ++jobsRequest.current;
    try {
      const data = await fetchSchedulerJobs();
      if (id !== jobsRequest.current) return data;
      setJobs(data);
      setError(null);
      loadedOnce.current = true;
      setLoaded(true);
      return data;
    } catch {
      if (id !== jobsRequest.current) return null;
      setError('Failed to load scheduler jobs');
      return null;
    } finally {
      if (id === jobsRequest.current) setLoading(false);
    }
  }, []);

  // A change to a job (Run now, Pause, Resume, a save) re-reads the summary too: its counts and next fire move.
  // It resolves with the re-read jobs (null when that read failed), which a save's toast quotes the next fire from.
  // The Day picture's day is re-read as well, whichever date it shows: its fires and statuses move with the change.
  const reload = useCallback(
    async () => (await Promise.all([loadJobs(), loadSummary(), dayReload.current?.()]))[0],
    [loadJobs, loadSummary],
  );
  const registerDayReload = useCallback((fn) => { dayReload.current = fn; }, []);

  // The poll tick, and the first load: skipped only for a tick on a screen already loaded, while the Operations pane
  // is hidden.
  const refresh = useCallback(async () => {
    if (loadedOnce.current && rootRef.current?.closest('[hidden]') != null) return;
    await Promise.all([loadJobs(), loadSummary(), loadPreview()]);
  }, [loadJobs, loadSummary, loadPreview, rootRef]);

  return {
    jobs, summary, loading, loaded, error, preview, previewFailed,
    loadJobs, loadPreview, reload, registerDayReload, refresh,
  };
}
