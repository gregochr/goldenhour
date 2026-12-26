import { useCallback, useEffect, useRef } from 'react';

/**
 * Remembers the control that opened a job's panel and gives it focus back when the panel closes; the Scheduler heading
 * takes focus when that control is gone. A mark gives no control, so the job's row label stands in for it.
 *
 * @param {object} options
 * @param {{current: HTMLElement|null}} options.rootRef the tab's root, to find a job's row label
 * @param {string|null} options.selectedKey the job whose panel is open
 * @param {(jobKey: string) => void} options.onSelect opens a job's panel
 * @returns {(jobKey: string, control: HTMLElement|null) => void} opens the panel, remembering what opened it
 */
export default function usePanelReturnFocus({ rootRef, selectedKey, onSelect }) {
  const openerRef = useRef(null);
  const wasOpenRef = useRef(false);

  const handleSelect = useCallback((jobKey, control) => {
    openerRef.current = control ?? rootRef.current?.querySelector(`[data-testid="scheduler-row-${jobKey}"]`) ?? null;
    onSelect(jobKey);
  }, [onSelect, rootRef]);

  // When the panel closes, focus goes back to what opened it; if that is gone, to the heading.
  useEffect(() => {
    const open = selectedKey != null;
    if (wasOpenRef.current && !open && openerRef.current) {
      const control = openerRef.current;
      if (control.isConnected) {
        control.focus({ preventScroll: true });
      } else {
        const heading = document.querySelector('[data-testid="scheduler-heading"]');
        heading?.focus({ preventScroll: true });
      }
      openerRef.current = null;
    }
    wasOpenRef.current = open;
  }, [selectedKey]);

  return handleSelect;
}
