import { useState, useEffect } from 'react';
import { getAuroraForecastPreview, runAuroraForecast } from '../api/auroraApi';
import { compareText } from '../utils/compareText.js';

/**
 * The aurora forecast dialog's state: reads the 3-night preview once, pre-selects the recommended nights, and runs
 * the chosen ones. The busy flag clears only when a run fails: a run that succeeds closes the dialog.
 *
 * @param {object} args
 * @param {Function} args.onClose called after a successful run
 * @param {Function} args.onComplete called with the run response after a successful run, before {@code onClose}
 * @returns {object} {@code preview}, {@code selectedNights}, {@code loading}, {@code running}, {@code error},
 *     {@code toggleNight} and {@code handleRun}
 */
export default function useAuroraForecastRun({ onClose, onComplete }) {
  const [preview, setPreview] = useState(null);
  const [selectedNights, setSelectedNights] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);

  // Fetch the 3-night preview on mount. loading/error already start at their
  // pending values (true/null), so no synchronous reset is needed here.
  useEffect(() => {
    let cancelled = false;
    getAuroraForecastPreview()
      .then((data) => {
        if (cancelled) return;
        setPreview(data);
        // Pre-select recommended nights
        const preSelected = new Set(
          data.nights.filter((n) => n.recommended).map((n) => n.date),
        );
        setSelectedNights(preSelected);
      })
      .catch(() => {
        if (!cancelled) setError('Failed to load aurora forecast preview. Please try again.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  function toggleNight(date) {
    setSelectedNights((prev) => {
      const next = new Set(prev);
      if (next.has(date)) {
        next.delete(date);
      } else {
        next.add(date);
      }
      return next;
    });
  }

  async function handleRun() {
    if (selectedNights.size === 0) return;
    setRunning(true);
    setError(null);
    try {
      const nights = Array.from(selectedNights).sort(compareText);
      const result = await runAuroraForecast(nights);
      onComplete(result);
      onClose();
    } catch {
      setError('Aurora forecast run failed. Check the logs for details.');
      setRunning(false);
    }
  }

  return { preview, selectedNights, loading, running, error, toggleNight, handleRun };
}
