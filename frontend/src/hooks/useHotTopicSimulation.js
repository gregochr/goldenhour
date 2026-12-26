import { useState, useEffect, useCallback } from 'react';
import {
  getSimulationState,
  toggleSimulation,
  toggleTopicType,
} from '../api/hotTopicSimulationApi.js';

/**
 * The hot topic simulation as the server holds it, and the two switches that change it. Each write answers with
 * the whole new state, which is adopted as it is.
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

  const toggleEnabled = async () => {
    try {
      const updated = await toggleSimulation();
      setState(updated);
    } catch {
      setError('Failed to toggle simulation');
    }
  };

  const toggleType = async (type) => {
    try {
      const updated = await toggleTopicType(type);
      setState(updated);
    } catch {
      setError(`Failed to toggle ${type}`);
    }
  };

  return { state, loading, error, toggleEnabled, toggleType };
}
