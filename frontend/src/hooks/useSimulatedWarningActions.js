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
  const { form, setField, submit, busy, formError, created, forgetCreated } = useSimulateWarning(load);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState(null);
  const [cleared, setCleared] = useState(false);
  // Set at once, so a second press in the same instant as the first sends nothing.
  const sending = useRef(false);

  // Takes the last clear's outcome off the screen, for when another action replaces it.
  const resetClear = () => {
    setClearError(null);
    setCleared(false);
  };

  const onSubmit = (event) => {
    resetClear();
    submit(event);
  };

  const onClear = async () => {
    if (sending.current) return;
    sending.current = true;
    setClearing(true);
    resetClear();
    try {
      await clearSimulatedWarnings();
      // The "Created" line would name a warning that is gone.
      forgetCreated();
      setCleared(true);
      await load();
    } catch {
      setClearError('The simulated warnings could not be cleared');
    } finally {
      sending.current = false;
      setClearing(false);
    }
  };

  return {
    form, setField, onSubmit, busy, formError, created, onClear, clearing, clearError, cleared,
  };
}
