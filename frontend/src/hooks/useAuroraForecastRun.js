import { useState, useEffect } from 'react';
import { getAuroraForecastPreview, runAuroraForecast } from '../api/auroraApi';
import { compareText } from '../utils/compareText.js';
import { AURORA_FORECAST_RUN, claimPaidRun, releasePaidRun } from '../utils/paidRuns.js';
import { BUSY_MESSAGE } from '../utils/startRunOptions.js';
import usePaidRunOut from './usePaidRunOut.js';

/**
 * The aurora forecast dialog's state: reads the 3-night preview once, pre-selects the recommended nights, and runs
 * the chosen ones. {@code running} stays true after a run that succeeds, which closes the dialog. The run itself is
 * recorded in {@code utils/paidRuns.js} until it is answered, whether or not the dialog is still there.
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
  const [done, setDone] = useState(false);
  const runOut = usePaidRunOut(AURORA_FORECAST_RUN);
  const running = runOut || done;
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
    if (done || selectedNights.size === 0 || !claimPaidRun(AURORA_FORECAST_RUN)) return;
    setError(null);
    try {
      const nights = Array.from(selectedNights).sort(compareText);
      const result = await runAuroraForecast(nights);
      setDone(true);
      onComplete(result);
      onClose();
    } catch (err) {
      // What follows a run can throw after `done` is set; the dialog must not stay on "Running…".
      setDone(false);
      setError(err?.response?.status === 409 ? BUSY_MESSAGE : 'Aurora forecast run failed. Check the logs for details.');
    } finally {
      releasePaidRun(AURORA_FORECAST_RUN);
    }
  }

  return { preview, selectedNights, loading, running, error, toggleNight, handleRun };
}
