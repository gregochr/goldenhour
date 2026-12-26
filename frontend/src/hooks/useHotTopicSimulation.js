import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getSimulationState,
  toggleSimulation,
  toggleTopicType,
} from '../api/hotTopicSimulationApi.js';

const LOAD_FAILED = { type: null, text: 'Failed to load simulation state' };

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

  useEffect(() => {
    void (async () => {
      await loadState();
    })();
  }, [loadState]);

  // Switches can be in flight together, and their answers can come back in either order; and one that fails may still
  // have been applied, its answer lost. Each is sent at once; after an overlap or a failure the server is asked again
  // once the last has answered, so the screen ends on what it holds.
  const out = useRef({ sent: 0, waiting: 0, unsure: false });

  const write = async (send, failure) => {
    const line = out.current;
    line.sent += 1;
    if (line.waiting > 0) line.unsure = true;
    line.waiting += 1;
    setError(null);
    try {
      setState(await send());
    } catch {
      line.unsure = true;
      setError(failure);
    }
    line.waiting -= 1;
    if (line.waiting > 0 || !line.unsure) return;
    line.unsure = false;
    const { sent } = line;
    // A switch pressed since then answers with a newer state, and its own outcome is the one to say.
    try {
      const data = await getSimulationState();
      if (line.sent === sent) setState(data);
    } catch {
      // A switch's own failure says more than this one, so it stays.
      if (line.sent === sent) setError((said) => said ?? LOAD_FAILED);
    }
  };

  const toggleEnabled = () => write(toggleSimulation, { type: null, text: 'Failed to toggle simulation' });
  const toggleType = (type) => write(() => toggleTopicType(type), { type, text: `Failed to toggle ${type}` });

  return { state, loading, error, toggleEnabled, toggleType };
}
