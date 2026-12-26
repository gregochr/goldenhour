import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getSimulationState,
  toggleSimulation,
  toggleTopicType,
} from '../api/hotTopicSimulationApi.js';

/**
 * The hot topic simulation as the server holds it, and the two switches that change it. Each write answers with
 * the whole new state, which is adopted as it is. {@code state} is null only when it never loaded.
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
      setError('Failed to load simulation state');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await loadState();
    })();
  }, [loadState]);

  // Switches can be in flight together, and their answers can come back in either order. Each is sent at once; when
  // two have overlapped, the server is asked again once the last has answered, so the screen ends on what it holds.
  const out = useRef({ sent: 0, waiting: 0, overlapped: false });

  const write = async (send, failure) => {
    const line = out.current;
    line.sent += 1;
    if (line.waiting > 0) line.overlapped = true;
    line.waiting += 1;
    setError(null);
    try {
      setState(await send());
    } catch {
      setError(failure);
    }
    line.waiting -= 1;
    if (line.waiting > 0 || !line.overlapped) return;
    line.overlapped = false;
    const { sent } = line;
    try {
      const data = await getSimulationState();
      // A switch pressed since then answers with a newer state.
      if (line.sent === sent) setState(data);
    } catch {
      setError('Failed to load simulation state');
    }
  };

  const toggleEnabled = () => write(toggleSimulation, 'Failed to toggle simulation');
  const toggleType = (type) => write(() => toggleTopicType(type), `Failed to toggle ${type}`);

  return { state, loading, error, toggleEnabled, toggleType };
}
