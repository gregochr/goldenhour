import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getSimulationState,
  toggleSimulation,
  toggleTopicType,
} from '../api/hotTopicSimulationApi.js';

const LOAD_FAILED = { type: null, text: 'Failed to load simulation state' };
const NO_ANSWER = 'No answer came back';
/** The switches still on their way, held outside the panel: one goes on when the reader leaves. */
const out = new Set();

/** A request that was sent and never answered: it may or may not have been applied. */
const isLost = (err) => Boolean(err?.request) && !err.response;

/**
 * The hot topic simulation as the server holds it, and the two switches that change it. Each write answers with
 * the whole new state, which is adopted as it is. {@code state} is null only when it never loaded.
 * {@code error} is {@code {type, text}}: the topic whose switch failed, or null for any other failure.
 */
export default function useHotTopicSimulation() {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadState = useCallback(async () => {
    try {
      const data = await getSimulationState();
      setState(data);
      setError(null);
    } catch {
      setError(LOAD_FAILED);
    } finally {
      setLoading(false);
    }
  }, []);

  // Switches can be in flight together, and their answers can come back in either order; and one that fails may still
  // have been applied, its answer lost. Each is sent at once; after an overlap or a failure the server is asked again
  // once the last has answered, so the screen ends on what it holds.
  const line = useRef({ sent: 0, waiting: 0, unsure: false });

  const reread = useCallback(async () => {
    const { sent } = line.current;
    // A switch pressed since then answers with a newer state, and its own outcome is the one to say.
    try {
      const data = await getSimulationState();
      if (line.current.sent !== sent) return;
      setState(data);
      setError((said) => (said?.lost ? { ...said, text: `${NO_ANSWER}; this is what the server holds` } : said));
    } catch {
      if (line.current.sent !== sent) return;
      // A switch's own failure says more than this one, so it stays.
      setError((said) => {
        if (said?.lost) return { ...said, text: `${NO_ANSWER}; the state shown may be out of date` };
        return said ?? LOAD_FAILED;
      });
    }
  }, []);

  useEffect(() => {
    let left = false;
    void (async () => {
      const earlier = [...out];
      await loadState();
      if (earlier.length === 0) return;
      // A switch an earlier visit left out: what was just read may be from before it landed.
      await Promise.allSettled(earlier);
      if (left) return;
      // One pressed here is still out: its own answer brings the re-read.
      if (line.current.waiting > 0) line.current.unsure = true;
      else await reread();
    })();
    return () => { left = true; };
  }, [loadState, reread]);

  const write = async (send, type, failure) => {
    const now = line.current;
    now.sent += 1;
    if (now.waiting > 0) now.unsure = true;
    now.waiting += 1;
    setError(null);
    const request = send();
    out.add(request);
    try {
      setState(await request);
    } catch (err) {
      now.unsure = true;
      setError(isLost(err) ? { type, text: NO_ANSWER, lost: true } : { type, text: failure });
    }
    out.delete(request);
    now.waiting -= 1;
    if (now.waiting > 0 || !now.unsure) return;
    now.unsure = false;
    await reread();
  };

  const toggleEnabled = () => write(toggleSimulation, null, 'Failed to toggle simulation');
  const toggleType = (type) => write(() => toggleTopicType(type), type, `Failed to toggle ${type}`);

  return { state, loading, error, toggleEnabled, toggleType };
}
