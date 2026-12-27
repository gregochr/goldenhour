import { useCallback, useState } from 'react';

/** Set once the reader dismisses the note: it stays away until the page is loaded again. */
let dismissedThisPageLoad = false;

/**
 * The map layers that failed to load, gathered for the one note that names them.
 *
 * @returns {{labels: string[], report: function(string): void, dismiss: function(): void}} `labels` is empty while
 *          nothing has failed, and after a dismissal
 */
export function useLayerFailures() {
  const [failed, setFailed] = useState([]);
  const [dismissed, setDismissed] = useState(dismissedThisPageLoad);
  const report = useCallback((label) => {
    setFailed((before) => (before.includes(label) ? before : [...before, label].sort((a, b) => a.localeCompare(b))));
  }, []);
  const dismiss = useCallback(() => {
    dismissedThisPageLoad = true;
    setDismissed(true);
  }, []);
  return { labels: dismissed ? [] : failed, report, dismiss };
}
