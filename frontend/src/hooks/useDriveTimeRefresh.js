import { useState, useRef, useId } from 'react';
import { refreshDriveTimes } from '../api/settingsApi';
import { apiErrorMessage } from '../utils/apiError.js';

const normalise = (pc) => (pc || '').replaceAll(/\s+/g, '').toLowerCase();

/**
 * The Settings dialog's drive times: which home they are for, the recalculation, and the focus
 * targets its three views land on.
 *
 * @param {object} options
 * @param {Function} options.setFocusRequest from `useFocusLanding`
 * @param {object|null} options.settings the served settings, as this render holds them
 * @param {Function} options.setSettings their writer
 * @param {Function} [options.onDriveTimesRefreshed] told that the drive times changed
 * @param {Function} [options.onDriveTimesRecalculated] told the new stamp
 * @returns {object} the refresh state, its refs and ids, and the handlers
 */
export default function useDriveTimeRefresh({
  setFocusRequest, settings, setSettings, onDriveTimesRefreshed, onDriveTimesRecalculated,
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [refreshResult, setRefreshResult] = useState(null);
  const [refreshError, setRefreshError] = useState(null);
  // Tracks the postcode that drive times were last calculated for.
  // Initialised from settings if drive times have been calculated before.
  const [driveTimesPostcode, setDriveTimesPostcode] = useState(null);
  const refreshBtnRef = useRef(null);
  const refreshStatusRef = useRef(null);
  const refreshDismissRef = useRef(null);
  const driveCalcRef = useRef(null);
  const refreshErrorRef = useRef(null);
  const refreshResultId = useId();
  const refreshErrorId = useId();

  /**
   * Recalculates the drive times, through three views of this one dialog: the settings body, a
   * spinner while the calculation runs, then the result — or the body again, with the error.
   *
   * <p>Each view replaces the last whole, so each carries its own landing (see `useFocusLanding`): the
   * spinner's status line, so the wait is announced rather than silent; the result's "Back to
   * settings", described by the count it reports; on a failure the Refresh button again, described
   * by the error, so a retry is one press away; and the error line itself should that button be
   * unable to take focus.
   */
  const handleRefresh = async () => {
    setRefreshing(true);
    setRefreshResult(null);
    setRefreshError(null);
    setFocusRequest([refreshStatusRef]);
    try {
      const result = await refreshDriveTimes();
      setRefreshResult(result);
      setSettings((prev) => prev ? { ...prev, driveTimesCalculatedAt: result.calculatedAt } : prev);
      setDriveTimesPostcode(settings?.homePostcode ?? null);
      onDriveTimesRefreshed?.();
      // The stamp alone. The server measured from the home it has stored, and `settings` here is
      // this render's copy, which a postcode save landing under the spinner has already overtaken.
      onDriveTimesRecalculated?.(result.calculatedAt);
      setFocusRequest([refreshDismissRef]);
    } catch (err) {
      const status = err?.response?.status;
      if (status === 429) {
        setRefreshError(apiErrorMessage(err, 'Drive times were refreshed recently. Please wait before trying again.'));
      } else if (status === 400) {
        setRefreshError('Set a home location first.');
      } else {
        setRefreshError('Something went wrong — please try again.');
      }
      setFocusRequest([refreshBtnRef, refreshErrorRef]);
    } finally {
      setRefreshing(false);
    }
  };

  /**
   * Back from the refresh's result to the settings body — the button and the backdrop both. The
   * Refresh button is disabled by now (the drive times match the postcode), so the landing is the
   * line the refresh just changed, "Last calculated: Just now".
   */
  const dismissRefreshResult = () => {
    setRefreshResult(null);
    setFocusRequest([driveCalcRef, refreshBtnRef]);
  };

  // Whether there is a home the drive times were not measured from.
  const postcodeChanged = settings?.homePostcode != null
    && normalise(settings.homePostcode) !== normalise(driveTimesPostcode);

  return {
    refreshing, refreshResult, refreshError, postcodeChanged, setDriveTimesPostcode,
    refreshBtnRef, refreshStatusRef, refreshDismissRef, driveCalcRef, refreshErrorRef,
    refreshResultId, refreshErrorId, handleRefresh, dismissRefreshResult,
  };
}
