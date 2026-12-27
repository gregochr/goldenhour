import { useRef, useState } from 'react';
import { clearSimulatedWarnings } from '../api/warningsAdminApi.js';
import useSimulateWarning from './useSimulateWarning.js';

/**
 * Both actions on simulated warnings, simulate and clear, as the props of the simulate form. Called by the panel,
 * not the form, so that what was typed and what came of the last send survive the form being taken down by a failed
 * reload.
 *
 * @param {() => Promise<void>} load re-reads the status once a warning has been stored or removed
 */
export default function useSimulatedWarningActions(load) {
  // One guard for both actions, set at once: a second press, of either button, sends nothing while one is out.
  const sendingRef = useRef(false);
  const { form, setField, submit, busy, formError, created, forgetOutcome } = useSimulateWarning(load, sendingRef);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState(null);
  const [cleared, setCleared] = useState(false);
  // Takes the last clear's outcome off the screen, for when another action replaces it.
  const resetClear = () => {
    setClearError(null);
    setCleared(false);
  };

  const onSubmit = (event) => {
    if (!sendingRef.current) resetClear();
    void submit(event); // it catches its own failures
  };

  const onClear = async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setClearing(true);
    resetClear();
    try {
      await clearSimulatedWarnings();
      // A "Created" line would name a warning that is gone, and a form problem is from before.
      forgetOutcome();
      setCleared(true);
      await load();
    } catch {
      setClearError('The simulated warnings could not be cleared');
      // A lost answer may still have removed them.
      await load();
    } finally {
      sendingRef.current = false;
      setClearing(false);
    }
  };

  return {
    form, setField, onSubmit, busy, formError, created, onClear, clearing, clearError, cleared,
  };
}
