import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAvailableModels } from '../api/modelsApi.js';
import { getSkyEvalOverview } from '../api/skyRatingEvalApi.js';
import { useVisiblePoll } from './useVisiblePoll.js';
import { apiErrorMessage } from '../utils/apiError.js';

/** How often the overview refetches while any session is running. */
const POLL_INTERVAL_MS = 4000;

/**
 * The Sky Eval overview and what comes with it: the load, the poll while a session is running, the models a check
 * may name, and the session row that is open. A run just asked for is opened by the first answer that lists it.
 *
 * @returns {object} `overview` (null until the first answer), `loadError`, `load(force)`, `expectRun(id)` to name
 *   the run whose session to open (call it before reloading), `openSessionId`, `toggleSession(id)` and
 *   `selectableModels`
 */
export function useSkyEvalOverview() {
  const [overview, setOverview] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [openSessionId, setOpenSessionId] = useState(null);
  const [availableModels, setAvailableModels] = useState(null);

  const seqRef = useRef(0);
  const inFlightRef = useRef(false);
  const pendingExpandRef = useRef(null);
  const lastLoadStartRef = useRef(0);
  // True from a successful POST until a load has answered for it, so polling survives a failed follow-up load.
  const [expandPending, setExpandPending] = useState(false);

  // One request at a time from the poll (a tick is skipped while one is in flight); a forced load (after a
  // submit) always goes, and only the newest response is applied, so an older one arriving late is dropped.
  const load = useCallback(async (force = false) => {
    if (inFlightRef.current && !force) return;
    seqRef.current += 1;
    const seq = seqRef.current;
    inFlightRef.current = true;
    lastLoadStartRef.current = Date.now();
    try {
      const res = await getSkyEvalOverview();
      if (seq !== seqRef.current) return;
      const data = res.data;
      setOverview(data);
      setLoadError(null);
      if (pendingExpandRef.current != null) {
        const session = data.sessions.find((s) => s.runs.some((r) => r.id === pendingExpandRef.current));
        if (session) {
          setOpenSessionId(session.id);
          pendingExpandRef.current = null;
          setExpandPending(false);
        } else if (!data.sessions.some((s) => s.status === 'RUNNING')) {
          // Nothing is running and the run is not listed: there is nothing left to wait for.
          pendingExpandRef.current = null;
          setExpandPending(false);
        }
      }
    } catch (err) {
      if (seq === seqRef.current) setLoadError(apiErrorMessage(err, err?.message || 'Failed to load Sky Eval'));
    } finally {
      if (seq === seqRef.current) inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    void (async () => { await load(); })();
  }, [load]);

  // The selectable models come from the backend, so a new model appears without a frontend edit. A failure is
  // not shown: the panel falls back to the models the overview names.
  useEffect(() => {
    void (async () => {
      try {
        const data = await getAvailableModels();
        setAvailableModels((data?.available ?? []).map((m) => m.name));
      } catch {
        setAvailableModels(null);
      }
    })();
  }, []);

  const anyRunning = overview?.sessions.some((s) => s.status === 'RUNNING') ?? false;
  // The hook fetches the moment it is enabled, straight after the load that enabled it; a tick is skipped when
  // the last load started less than one interval ago.
  const poll = useCallback(() => {
    if (Date.now() - lastLoadStartRef.current < POLL_INTERVAL_MS) return;
    void load();
  }, [load]);
  useVisiblePoll(poll, POLL_INTERVAL_MS, { enabled: anyRunning || expandPending });

  const expectRun = (runId) => {
    pendingExpandRef.current = runId;
    setExpandPending(runId != null);
  };

  const toggleSession = (id) => setOpenSessionId((current) => (current === id ? null : id));

  const selectableModels = useMemo(() => {
    if (availableModels && availableModels.length > 0) return availableModels;
    return overview ? overview.models.map((m) => m.model) : [];
  }, [availableModels, overview]);

  return {
    overview, loadError, load, expectRun, openSessionId, toggleSession, selectableModels,
  };
}
